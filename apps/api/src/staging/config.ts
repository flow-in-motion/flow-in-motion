import { envValidationSchema } from '../config/env.validation';

const productionProject = 'xetrfbjblunoygvenubw';

export function stagingConfig(env: NodeJS.ProcessEnv) {
  const ref = env.STAGING_PROJECT_REF;
  const url = env.SUPABASE_URL;
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
  const password = env.STAGING_ACCESS_PASSWORD;
  const origin = env.APP_URL;
  const port = Number(env.PORT ?? '3000');

  if (
    !ref ||
    ref === productionProject ||
    !/^[a-z0-9]{20}$/.test(ref) ||
    url !== `https://${ref}.supabase.co` ||
    !publishableKey ||
    !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(publishableKey) ||
    !env.SUPABASE_SECRET_KEY?.startsWith('sb_secret_') ||
    env.POSTGRES_DB !== 'postgres' ||
    env.POSTGRES_RUNTIME_USER !== `research_tracker_app.${ref}` ||
    env.POSTGRES_VERIFY_SUPABASE_PROJECT !== 'true' ||
    env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
    env.NODE_ENV !== 'production' ||
    envValidationSchema.validate(env, { allowUnknown: true }).error
  ) {
    throw new Error(
      'Check staging Auth, runtime database and production-mode settings',
    );
  }
  if (
    env.FEEDBACK_EMAIL_TO ||
    env.INVITATION_EMAIL_FROM ||
    env.DATABASE_SECRET_ARN ||
    env.POSTGRES_USER ||
    env.POSTGRES_PASSWORD ||
    env.POSTGRES_MIGRATION_USER ||
    env.POSTGRES_MIGRATION_PASSWORD
  ) {
    throw new Error(
      'Remove mail, bootstrap and migration settings from the staging service',
    );
  }
  if (!password || password.trim().length < 32 || password.length > 256) {
    throw new Error(
      'Set STAGING_ACCESS_PASSWORD to a random 32–256 character passphrase',
    );
  }

  const loopback = origin === `http://127.0.0.1:${port}`;
  if (
    !origin ||
    (!loopback && !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin)) ||
    (env.RENDER_EXTERNAL_URL && env.RENDER_EXTERNAL_URL !== origin)
  ) {
    throw new Error(
      'Set APP_URL to the exact Render HTTPS origin or local loopback origin',
    );
  }

  const commit = env.RENDER_GIT_COMMIT;
  return {
    port,
    host: loopback ? '127.0.0.1' : '0.0.0.0',
    origin,
    password,
    auth: { url, publishableKey },
    commit: commit && /^[0-9a-f]{40}$/.test(commit) ? commit : null,
  };
}

export type StagingConfig = ReturnType<typeof stagingConfig>;

export async function checkAuthSettings({
  url,
  publishableKey,
}: StagingConfig['auth']) {
  const response = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: publishableKey },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('Unable to confirm staging Auth settings');
  const settings = (await response.json()) as {
    disable_signup?: boolean;
    external?: { anonymous_users?: boolean; email?: boolean };
  };
  if (
    settings.disable_signup !== true ||
    settings.external?.anonymous_users !== false ||
    settings.external.email !== true
  ) {
    throw new Error(
      'Disable public signup and anonymous sign-ins, and enable email sign-in',
    );
  }
}
