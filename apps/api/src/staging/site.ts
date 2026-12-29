import type { NestExpressApplication } from '@nestjs/platform-express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import helmet from 'helmet';
import type { StagingConfig } from './config';

const accessPath = '/_staging/access';
const lifetime = 8 * 60 * 60 * 1000;
const gate = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Private staging</title><style>
body{display:grid;place-items:center;min-height:100svh;margin:0;background:#f1f4f6;color:#172335;font:16px/1.55 system-ui}
main{width:min(85vw,22rem)} h1{margin:0} p{color:#526071} label{font-weight:600}
input,button{display:block;box-sizing:border-box;width:100%;padding:.75rem;margin:.5rem 0 1rem;border:1px solid #98a8b6;border-radius:.5rem;font:inherit}
button{cursor:pointer;background:#184c47;color:white;border:0}
</style></head><body><main><h1>Private staging</h1>
<p>For invited reviewers only. Use synthetic data throughout this site.</p>
<form method="post" action="${accessPath}">
<label for="password">Staging passphrase</label>
<input type="password" name="password" id="password" autocomplete="off" required>
<button>Continue to sign in</button></form></main></body></html>`;

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export function installStagingSite(
  app: NestExpressApplication,
  config: StagingConfig,
) {
  const dist = join(__dirname, '../../../web/dist');
  const index = readFileSync(join(dist, 'index.html'), 'utf8');
  if (!index.includes('src="/_staging/config.js"')) {
    throw new Error('Run build:staging before starting the service');
  }

  const secure = config.origin.startsWith('https:');
  const cookie = secure ? '__Host-staging' : 'staging-local';
  const sessions = new Map<string, number>();
  const expected = digest(config.password);
  const server = app.getHttpAdapter().getInstance();
  server.use(
    helmet({
      strictTransportSecurity: secure,
      referrerPolicy: { policy: 'same-origin' },
      frameguard: { action: 'deny' },
      contentSecurityPolicy: {
        directives: {
          connectSrc: ["'self'", config.auth.url],
          frameAncestors: ["'none'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          mediaSrc: ["'self'", 'blob:'],
          upgradeInsecureRequests: secure ? [] : null,
        },
      },
    }),
  );

  // One process, one bounded set of reviewer sessions. A restart revokes all.
  let failures = 0;
  let resetAt = 0;
  server.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
    if (req.method === 'POST' && req.path === accessPath) {
      if (
        req.headers.origin !== config.origin ||
        !req.is('application/x-www-form-urlencoded')
      ) {
        return res.sendStatus(403);
      }
      if (Date.now() >= resetAt) {
        failures = 0;
        resetAt = Date.now() + 60_000;
      }
      if (failures >= 20) return res.sendStatus(429);
      return next();
    }
    const token = req.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${cookie}=`))
      ?.slice(cookie.length + 1);
    if (token && (sessions.get(token) ?? 0) > Date.now()) return next();
    if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
      return res.status(401).send(gate);
    }
    return res.sendStatus(401);
  });
  app.useBodyParser('urlencoded', { extended: false, limit: '2kb' });
  // Express normally accepts case and trailing-slash aliases. Only the exact
  // path checked for origin and throttling above may issue a new session.
  server.post(accessPath, (req, res) => {
    if (req.path !== accessPath) return res.sendStatus(404);
    const body = req.body as { password?: unknown } | undefined;
    if (
      typeof body?.password !== 'string' ||
      !timingSafeEqual(digest(body.password), expected)
    ) {
      failures++;
      return res
        .status(401)
        .send(
          gate.replace(
            '<form',
            '<p role="alert">Incorrect passphrase.</p><form',
          ),
        );
    }
    const token = randomBytes(32).toString('base64url');
    if (sessions.size >= 100) sessions.delete(sessions.keys().next().value!);
    sessions.set(token, Date.now() + lifetime);
    res.cookie(cookie, token, {
      path: '/',
      httpOnly: true,
      secure,
      sameSite: 'strict',
      maxAge: lifetime,
    });
    return res.redirect(303, '/');
  });
  server.get('/_staging/config.js', (_req, res) => {
    res.type('js').send(`window.stagingAuth=${JSON.stringify(config.auth)};`);
  });
  server.get('/_staging/version', (_req, res) => {
    res.json({ commit: config.commit });
  });
  app.useStaticAssets(dist, { redirect: false });
  server.get(
    /^(?!\/(?:api|health|assets|_staging)(?:\/|$)).*/i,
    (req, res, next) => {
      if (!req.accepts('html')) return next();
      return res.send(index);
    },
  );
}
