import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkAuthSettings, stagingConfig } from './staging/config';
import { installStagingSite } from './staging/site';

async function bootstrap() {
  if (existsSync(join(__dirname, '../../../.env'))) {
    throw new Error('Use a clean staging checkout without a root .env file');
  }
  const config = stagingConfig(process.env);
  await checkAuthSettings(config.auth);
  // Load Nest's environment module only after validating the staging target.
  const { createApp } = await import('./create-app');
  const app = await createApp((app) => installStagingSite(app, config));
  await app.listen(config.port, config.host);
}

bootstrap().catch((error: unknown) => {
  console.error(
    'Staging startup failed',
    error instanceof Error ? error.message : 'unknown error',
  );
  process.exit(1);
});
