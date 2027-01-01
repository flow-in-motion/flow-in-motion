import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { users } from '@research-tracker/migrations';
import { eq } from 'drizzle-orm';
import * as jwksRsa from 'jwks-rsa';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DrizzleService } from '../../db/drizzle.service';
import { SupabaseAdminService } from './supabase-admin.service';
import {
  prefetchSupabaseSigningKeys,
  supabaseJwksUri,
} from './supabase-signing-keys';

interface SupabaseAccessTokenPayload {
  sub: string;
  aud: string | string[];
  email?: string;
  role?: string;
  user_metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AuthenticatedPrincipal {
  sub: string;
  applicationUserId?: string;
  amr?: unknown;
  email?: string;
  displayName?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly drizzle: DrizzleService,
    private readonly supabaseAdmin: SupabaseAdminService,
  ) {
    const supabaseUrl = configService
      .getOrThrow<string>('SUPABASE_URL')
      .replace(/\/$/, '');
    const issuer = `${supabaseUrl}/auth/v1`;
    const audience = configService.get<string>(
      'SUPABASE_JWT_AUDIENCE',
      'authenticated',
    );

    const jwksUri = supabaseJwksUri(supabaseUrl);

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      issuer,
      audience,
      algorithms: ['ES256', 'RS256'],
      secretOrKeyProvider: jwksRsa.passportJwtSecret({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 5,
        jwksUri,
        // Use the keys fetched during start-up rather than waiting on a
        // network call during the first request (see supabase-signing-keys).
        getKeysInterceptor: () => prefetchSupabaseSigningKeys(jwksUri),
      }),
    });
  }

  async validate(
    payload: SupabaseAccessTokenPayload,
  ): Promise<AuthenticatedPrincipal> {
    if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
      throw new UnauthorizedException(
        'Supabase access token does not contain a subject claim',
      );
    }

    const sub = payload.sub.trim();
    // Account state can change while a JWT and the user lookup cache are valid.
    const [account] = await this.drizzle.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.externalAuthId, sub))
      .limit(1);

    if (account && account.status !== 'active') {
      throw new ForbiddenException('Your account is not active');
    }
    if (!account) {
      // New identities can still onboard. A deleted Auth identity with a
      // previously issued token must not be treated as a first-time user.
      await this.supabaseAdmin.assertUserExists(sub);
    }

    const metadata = payload.user_metadata ?? {};
    const displayName = [
      metadata.display_name,
      metadata.full_name,
      metadata.name,
      metadata.preferred_username,
    ].find(
      (value): value is string =>
        typeof value === 'string' && Boolean(value.trim()),
    );

    return {
      sub,
      applicationUserId: account?.id,
      amr: payload.amr,
      email: payload.email,
      displayName: displayName?.trim(),
    };
  }
}
