import { test } from 'node:test';
import { runHostedApp } from './hosted-app.mjs';

test('hosted synthetic application journey', { timeout: 8 * 60_000 }, (t) =>
  runHostedApp({ report: (line) => t.diagnostic(line) }));
