import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import { envValidationSchema } from './config/env.validation';
import { DrizzleService } from './db/drizzle.service';
import { SupabaseAdminService } from './modules/auth/supabase-admin.service';
import { AccountDeletionService } from './modules/users/account-deletion.service';

// Explicit operator action only. Do not load a local .env or default to a
// deployment. The operator supplies the same runtime environment as the API.
async function resume(userId: string) {
  const result = envValidationSchema.validate(process.env, {
    allowUnknown: true,
  });
  const config = new ConfigService(result.value as Record<string, unknown>);
  if (result.error || !config.get<string>('SUPABASE_SECRET_KEY')) {
    throw new Error('Incomplete API configuration');
  }
  const db = new DrizzleService(config);
  db.onModuleInit();
  try {
    const service = new AccountDeletionService(
      db,
      new SupabaseAdminService(config),
    );
    await service.finishPendingDeletion(userId);
  } finally {
    await db.onModuleDestroy();
  }
}

if (require.main === module) {
  const userId = process.argv[2];
  if (!userId || !isUUID(userId) || process.argv.length !== 3) {
    console.error(
      'Usage: node dist/resume-account-deletion.js <application-user-uuid>',
    );
    process.exitCode = 1;
  } else {
    void resume(userId).then(
      () => console.log('Account deletion committed.'),
      () => {
        console.error(
          'Deletion was not confirmed. Check configuration and pending status.',
        );
        process.exitCode = 1;
      },
    );
  }
}
