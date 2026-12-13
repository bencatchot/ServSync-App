import { chromium, webkit, expect, test, type Browser } from '@playwright/test';

// Run the real login UI with synthetic responses only. Never submit a profile.
for (const [engine, width] of [[chromium, 1366], [webkit, 390]] as const) {
  test.describe(`Shared login profile lookup at ${width}px`, () => {
    let browser: Browser;
    test.beforeAll(async () => { browser = await engine.launch(); });
    test.afterAll(async () => { await browser?.close(); });

    for (const scenario of ['homeowner', 'contractor', 'missing'] as const) {
      test(`wait for a confirmed profile result: ${scenario}`, async () => {
        const origin = new URL(process.env.TEST_APP_URL!).origin;
        const page = await browser.newPage({
          viewport: { width, height: 844 }, isMobile: width === 390, hasTouch: width === 390, serviceWorkers: 'block',
        });
        const user = { id: '11111111-1111-4111-8111-111111111111', email: 'login@example.invalid' };
        let lookups = 0;
        let writes = 0;
        let logins = 0;
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        await page.route('**/*', async route => {
          const req = route.request();
          const url = new URL(req.url());
          const read = req.method() === 'GET';
          if (read && url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
          if (url.pathname === '/auth/v1/token' && req.method() === 'POST') {
            logins++;
            return route.fulfill({ json: {
              user, access_token: 'local-test-only', refresh_token: 'local-test-only', token_type: 'bearer', expires_in: 3600,
            } });
          }
          if (url.pathname === '/rest/v1/profiles') {
            if (!read) writes++;
            if (read && url.searchParams.get('id') === 'eq.' + user.id) {
              const attempt = ++lookups;
              if (attempt === 1) {
                await pending;
                if (scenario === 'missing') return route.fulfill({ json: [] });
                return route.fulfill({ status: 403, json: { message: 'Synthetic read failure' } });
              }
              return route.fulfill({ json: [{ ...user, role: scenario, full_name: 'Fictional user' }] });
            }
          }
          return route.fulfill({ json: [] });
        });
        try {
          await page.goto(origin);
          await page.locator('header').getByRole('link', { name: 'Log in', exact: true }).click();
          await page.getByLabel('Email', { exact: true }).fill(user.email);
          await page.getByLabel('Password', { exact: true }).fill('local-test-only');
          await page.evaluate(() => {
            const observer = new MutationObserver(() => {
              if (document.body.textContent?.includes('Finish profile setup')) document.body.dataset.setupSeen = 'yes';
            });
            observer.observe(document.body, { childList: true, subtree: true });
          });
          await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
          await expect.poll(() => lookups).toBe(1);
          await expect(page.getByRole('status')).toContainText('Loading your account');
          const setup = page.getByRole('button', { name: 'Create profile' });
          await expect(setup).toHaveCount(0);
          release();
          if (scenario === 'missing') {
            await expect(setup).toBeVisible();
            await expect(page.getByRole('heading', { name: 'Finish profile setup' })).toBeVisible();
          } else {
            await expect(page.getByRole('alert')).toContainText('couldn’t load your account');
            await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
            await expect(setup).toHaveCount(0);
            await page.getByRole('button', { name: 'Try again' }).click();
            const portal = scenario === 'contractor' ? 'Contractor Portal' : 'Homeowner Portal';
            await expect(page.locator(`nav[aria-label="${portal} mobile navigation"]`)).toHaveCount(1);
            await expect(page.locator('body')).not.toHaveAttribute('data-setup-seen', 'yes');
          }
          expect(logins).toBe(1);
          expect(writes).toBe(0);
        } finally {
          release();
          await page.close();
        }
      });
    }
  });
}
