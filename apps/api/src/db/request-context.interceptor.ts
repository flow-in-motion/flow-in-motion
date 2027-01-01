// apps/api/src/db/request-context.interceptor.ts
import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Observable, from } from 'rxjs';
import type { PoolClient } from 'pg';
import * as schema from '@research-tracker/migrations';
import { DrizzleService } from './drizzle.service';
import { requestContextStorage } from './request-context';
import type { AuthenticatedPrincipal } from '../modules/auth/jwt.strategy';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedPrincipal;
}

/**
 * Opens the request transaction and applies its settings in one
 * simple-protocol batch (one database round trip). Simple-protocol queries
 * can't take bind parameters, so every value is escaped as a literal.
 */
export function buildRequestSetupSql(
  client: Pick<PoolClient, 'escapeLiteral'>,
  values: Array<[string, string]>,
): string {
  const calls = values
    .map(
      ([name, value]) =>
        `set_config(${client.escapeLiteral(name)}, ${client.escapeLiteral(value)}, true)`,
    )
    .join(', ');
  return `BEGIN; SELECT ${calls};`;
}

/** PostgreSQL rolled this request back in full, so the client can repeat it. */
function toRequestError(error: unknown): Error {
  const failure = error as { code?: string; cause?: { code?: string } } | null;
  if ((failure?.code ?? failure?.cause?.code) === '40P01') {
    return new ConflictException(
      'Another change to this record is in progress. Try again.',
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  constructor(
    private readonly drizzle: DrizzleService,
    private readonly configService: ConfigService,
  ) {}

  /** The transaction-local settings each request runs with. */
  private requestSettings(
    tenantId: string | null,
    userId: string | null,
  ): Array<[string, string]> {
    const values: Array<[string, string]> = [
      [
        'statement_timeout',
        String(
          this.configService.get<number>('POSTGRES_QUERY_TIMEOUT_MS', 10_000),
        ),
      ],
    ];
    if (tenantId) values.push(['app.current_tenant_id', tenantId]);
    if (userId) values.push(['app.current_user_id', userId]);
    return values;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const handler = context.getHandler();
    if (
      Reflect.getMetadata('ownsRequestTransaction', handler) === true ||
      req.originalUrl === '/health' ||
      req.originalUrl.startsWith('/health/')
    ) {
      return next.handle();
    }

    return from(this.handle(context, next));
  }

  private async handle(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const tenantIdMatch = req.originalUrl.match(/\/tenant\/([^/]+)/);
    const tenantId = tenantIdMatch?.[1] ?? null;

    // The JWT strategy checked the identity and loaded its application user ID.
    const userId = req.user?.applicationUserId ?? null;

    const client = await this.drizzle.getClient();
    const tx = drizzle(client, { schema });

    try {
      // Previously BEGIN plus one query per setting (up to four round trips).
      await client.query(
        buildRequestSetupSql(client, this.requestSettings(tenantId, userId)),
      );
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
      throw err;
    }

    return new Promise((resolve, reject) => {
      requestContextStorage.run({ tenantId, userId, tx }, () => {
        next.handle().subscribe({
          next: (value) => {
            // Commit BEFORE resolving — the HTTP response only goes out
            // once the database has genuinely, durably confirmed the write.
            // This closes the window where a client could be told "success"
            // moments before (or even instead of) the actual commit.
            client
              .query('COMMIT')
              .then(() => {
                resolve(value);
              })
              .catch((commitErr) => {
                reject(toRequestError(commitErr));
              })
              .finally(() => client.release());
          },
          error: (err) => {
            client
              .query('ROLLBACK')
              .catch(() => undefined)
              .finally(() => client.release());
            reject(toRequestError(err));
          },
        });
      });
    });
  }
}
