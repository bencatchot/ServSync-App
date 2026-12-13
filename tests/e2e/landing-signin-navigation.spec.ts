import { chromium, webkit, expect, test, type Browser } from '@playwright/test';

// Exercise actual native pointer/focus/navigation behavior; never submit Auth forms.
for (const browserName of ['chromium', 'webkit'] as const) {
  test.describe(`${browserName} public sign-in navigation`, () => {
    let browser: Browser;
    test.beforeAll(async () => { browser = await ({ chromium, webkit })[browserName].launch(); });
    test.afterAll(async () => { await browser?.close(); });
    for (const width of [1440, 820, 390]) {
      test(`one visible login opens the shared form at ${width}px`, async () => {
        const context = await browser.newContext({ viewport: { width, height: 1000 }, hasTouch: width < 1000 });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(process.env.TEST_APP_URL!);
        const login = page.locator('header').getByRole('link', { name: 'Log in', exact: true });
        await expect(login).toBeInViewport();
        if (width < 1000) await login.tap();
        else await login.click();
        await expect(page).toHaveURL(/#\/home\?mode=signin$/);
        await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
        await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
        await expect(page.getByText('Use the email and password for your homeowner or contractor account.')).toBeVisible();
        await page.goBack();
        await expect(login).toBeVisible();
        await page.goForward();
        await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
        await page.reload();
        await page.getByRole('button', { name: 'Forgot password?' }).click();
        await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
        const portal = page.getByLabel('Account type for the reset link');
        await expect(portal).toHaveValue('');
        await page.getByLabel('Email', { exact: true }).fill('login-test@example.invalid');
        const reset = page.getByRole('button', { name: 'Send reset instructions' });
        await expect(reset).toBeDisabled();
        await portal.selectOption('contractor');
        await expect(reset).toBeEnabled();
        await portal.selectOption('homeowner');
        await expect(reset).toBeEnabled();
        await page.getByRole('button', { name: /sign in/i }).click();
        await page.getByRole('link', { name: /Choose an account type/ }).click();
        await expect(page.locator('#get-started')).toBeInViewport();
        for (const role of ['homeowner', 'contractor']) {
          const signup = page.locator(`#get-started a[href="#/${role}?mode=signup"]`);
          await signup.click();
          await expect(page.getByRole('heading', { name: role === 'homeowner' ? 'Create homeowner account' : 'Create free contractor account' })).toBeVisible();
          await page.goBack();
          await expect(signup).toBeVisible();
        }
        expect(errors).toEqual([]);
        await context.close();
      });
    }
    test('keyboard, Trust & Safety and old role links still open sign-in', async () => {
      const context = await browser.newContext({ baseURL: process.env.TEST_APP_URL });
      const page = await context.newPage();
      await page.goto('/');
      await page.locator('footer').getByRole('link', { name: 'Log in' }).press('Enter');
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeInViewport();
      await page.goBack();
      await page.locator('footer').getByRole('link', { name: 'Trust & Safety' }).click();
      await page.getByRole('link', { name: 'Log in', exact: true }).click();
      await expect(page).toHaveURL(/#\/home\?mode=signin$/);
      await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
      for (const role of ['homeowner', 'contractor']) {
        await page.goto(`/#/${role}`);
        await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
        await expect(page.locator('main').getByText(new RegExp(`^${role}$`, 'i'))).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
      }
      await context.close();
    });
  });
}
