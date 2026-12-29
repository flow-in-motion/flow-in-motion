import assert from 'node:assert/strict';
import { runHostedApp } from './hosted-app.mjs';

// Pass the page of a new, isolated QA tab owned by the paired browser session.
// This function never creates, closes, focuses, or selects another tab.
export async function runHostedBrowser(page, env = process.env) {
  if (page.url() !== 'about:blank') throw new Error('Start with a new blank staging QA tab');
  const lines = [];
  try {
    await runHostedApp({
      env,
      report: (line) => lines.push(line),
      browser: (input) => checkBrowser(page, input),
    });
    return { passed: true, checks: lines };
  } catch (error) {
    return { passed: false, checks: lines, error: error.message };
  }
}

async function checkBrowser(page, { target, owner, invitee, workspaceId, eventTitle, date, report, accessPassword }) {
  const allowed = new Set([target.app, target.api, target.auth]);
  const projects = `/api/v1/tenant/${workspaceId}/projects`;
  let failProjects = false;
  let faults = 0;
  const routeRequests = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!allowed.has(url.origin)) return route.abort();
    if (failProjects && url.origin === target.api && url.pathname === projects &&
        req.method() === 'GET') {
      faults += 1;
      if (faults > 4) return route.abort();
      return route.fulfill({
        status: 503,
        headers: { 'access-control-allow-origin': target.app },
        json: { message: 'Synthetic dashboard recovery check' },
      });
    }
    if (url.origin === target.auth && req.method() === 'POST') {
      // Prevent a misconfigured redirect from forwarding the password grant.
      const response = await route.fetch({ maxRedirects: 0, timeout: 8_000 });
      try {
        if (response.status() >= 300 && response.status() < 400) return await route.abort();
        return await route.fulfill({ response });
      } finally {
        await response.dispose();
      }
    }
    return route.fallback();
  };

  const wait = { state: 'visible', timeout: 25_000 };
  const open = async (path) => {
    const response = await page.goto(`${target.app}${path}`, {
      waitUntil: 'domcontentloaded', timeout: 15_000,
    });
    assert.ok(response?.ok() && new URL(page.url()).origin === target.app, 'Failed staging navigation');
  };
  const signIn = async (person) => {
    await page.getByLabel('Email address', { exact: true }).fill(person.email, { timeout: 8_000 });
    await page.getByLabel('Password', { exact: true }).fill(person.password, { timeout: 8_000 });
    await page.getByRole('button', { name: 'Sign in', exact: true }).click({ timeout: 8_000 });
  };
  const signOut = async () => {
    await page.getByRole('button', { name: /account menu/i }).click({ timeout: 8_000 });
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click({ timeout: 8_000 });
    await page.waitForURL((url) => url.origin === target.app && url.pathname === '/sign-in', { timeout: 15_000 });
  };
  let phase = 'install staging network guard';
  await page.route('**/*', routeRequests);
  try {
    phase = 'staging gate appears before the app sign-in';
    const locked = await page.goto(`${target.app}/`, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    assert.equal(locked?.status(), 401);
    await page.getByLabel('Staging passphrase', { exact: true }).fill(accessPassword, { timeout: 8_000 });
    await page.getByRole('button', { name: 'Continue to sign in', exact: true }).click({ timeout: 8_000 });
    await page.waitForURL((url) => url.origin === target.app && url.pathname === '/sign-in', { timeout: 15_000 });
    phase = 'synthetic password sign-in and dashboard rendering';
    const start = performance.now();
    await signIn(owner);
    const dashboard = page.getByRole('heading', { name: 'Dashboard', exact: true });
    await dashboard.waitFor(wait);
    report(`Warm staging sign-in to dashboard: ${Math.round(performance.now() - start)} ms`);

    phase = 'dashboard research agenda opens';
    const agenda = page.getByRole('button', { name: 'Research agenda', exact: true });
    await agenda.click({ timeout: 8_000 });
    const monthDelta = await page.evaluate((eventDate) => {
      const now = new Date();
      const [year, month] = eventDate.split('-').map(Number);
      return (year - now.getFullYear()) * 12 + month - now.getMonth() - 1;
    }, date);
    assert.ok(Math.abs(monthDelta) <= 1, 'Fixture is outside the current calendar window');
    const checkEvent = async (parent) => {
      if (monthDelta) {
        await parent.getByRole('button', { name: monthDelta > 0 ? 'Next month' : 'Previous month' })
          .click({ timeout: 8_000 });
      }
      await parent.getByRole('button', { name: eventTitle }).waitFor(wait);
    };
    await checkEvent(page.locator('#dashboard-agenda'));

    phase = 'calendar renders the same updated staging event';
    await open('/calendar');
    await page.getByRole('heading', { name: 'Calendar', exact: true }).waitFor(wait);
    await checkEvent(page);

    phase = 'dashboard recovers from a browser-local projects failure';
    failProjects = true;
    await open('/');
    await page.getByText('Dashboard could not be loaded', { exact: true }).waitFor(wait);
    assert.ok(faults > 0 && faults <= 4, 'Expected only the bounded synthetic faults');
    failProjects = false;
    await page.getByRole('button', { name: 'Try again', exact: true }).click({ timeout: 8_000 });
    await dashboard.waitFor(wait);

    phase = 'browser sign-out returns to sign-in';
    await signOut();

    phase = 'a fresh synthetic account can create its workspace from onboarding';
    await signIn(invitee);
    await page.getByLabel(/workspace name/i).fill(`QA onboarding ${workspaceId.slice(0, 8)}`, { timeout: 25_000 });
    await page.getByRole('button', { name: 'Create Workspace', exact: true }).click({ timeout: 8_000 });
    await dashboard.waitFor(wait);
    await signOut();
    report(`Browser sign-in, onboarding, agenda, calendar, retry (${faults} synthetic failures), and sign-out passed`);
  } catch {
    // Playwright action logs can contain submitted form values.
    throw new Error(`Hosted browser check failed during: ${phase}`);
  } finally {
    await page.unroute('**/*', routeRequests);
  }
}
