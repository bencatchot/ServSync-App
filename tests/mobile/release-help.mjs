// Run against an unpacked standard app's public/ directory. All requests are
// intercepted, including session, storage and realtime. No live accounts.
import { webkit } from 'playwright';
import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';

const root = resolve(process.argv[2]);
const internal = process.argv[3] === '--internal';
const androidQa = process.argv[3] === '--android-qa';
const origin = 'https://release-test.invalid';
const browser = await webkit.launch();
const forbidden = /beta guide|beta feedback|private beta|during beta|free trial|test accounts only|pay online|subscribe now|upgrade plan/i;
const button = (page, name) => page.getByRole('button', { name, exact: true });
const check = async page => {
  await expect(page.locator('body')).not.toContainText(forbidden);
  await expect(page.locator('a[href*="stripe.com"],a[href*="apps.apple.com"]')).toHaveCount(0);
};

async function run(role, fresh) {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(5500);
  await ctx.routeWebSocket(/.*/, socket => socket.close());
  const id = '00000000-0000-4000-8000-000000000011';
  const email = role + '@example.invalid';
  const user = { id, email, role: 'authenticated', aud: 'authenticated', user_metadata: { role }, app_metadata: {} };
  const profile = { id, email, full_name: 'Sample Reviewer', role };
  const contractor = { id: '00000000-0000-4000-8000-000000000012', owner_user_id: id, business_name: 'Fictional Home Repair', service_categories: [], service_areas: [], service_zip_codes: [], license_number: '', insurance_status: '', bonded_status: '', account_status: 'active' };
  let signups = 0;
  let logins = 0;
  await ctx.route('**/*', async route => {
    const request = route.request();
    const u = new URL(request.url());
    if (u.origin === origin) {
      const path = resolve(root, '.' + (u.pathname === '/' ? '/index.html' : u.pathname));
      assert(path.startsWith(root + sep));
      const contentType = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[extname(path)];
      return route.fulfill({ path, contentType });
    }
    if (!u.hostname.endsWith('.supabase.co')) return route.abort();
    const reply = json => route.fulfill({ json, headers: { 'access-control-allow-origin': origin } });
    if (u.pathname === '/auth/v1/signup') {
      signups++;
      if (request.postDataJSON().data.role !== role) errors.push('wrong signup role');
      return reply({ ...user, identities: [{ id }] });
    }
    if (u.pathname === '/auth/v1/token') {
      logins++;
      return reply({ user, access_token: 'offline-fixture', refresh_token: 'offline', expires_in: 3600, token_type: 'bearer' });
    }
    if (u.pathname === '/auth/v1/user') return reply(user);
    if (/stripe|checkout|request_deletion|send_notification|create_support/.test(u.pathname)) errors.push('unexpected action');
    if (androidQa && /support_inquir/.test(u.pathname) && request.method() !== 'GET') errors.push('unexpected support mutation');
    if (u.pathname === '/rest/v1/profiles') return reply([profile]);
    if (u.pathname === '/rest/v1/contractor_profiles' && role === 'contractor') return reply(fresh ? [] : [contractor]);
    if (u.pathname.endsWith('servsync_closure_operator_available')) return reply(false);
    return reply([]);
  });
  const page = await ctx.newPage();
  page.on('pageerror', err => errors.push(err.name));
  try {
    if (androidQa) {
      await page.goto(origin + '/#/privacy');
      const notice = page.getByRole('complementary', { name: 'Account deletion availability' });
      await expect(notice).toContainText('without reinstalling the app or signing in');
      await expect(notice.getByRole('link', { name: 'support@servsync.app' })).toHaveAttribute('href', 'mailto:support@servsync.app?subject=ServSync%20account%20and%20data%20deletion%20request');
      await expect(notice).toContainText('Android or on the web');
      const box = await notice.boundingBox();
      assert(box && box.y < 844 && box.x >= 0 && box.x + box.width <= 390);
    }
    if (fresh) {
      await page.goto(origin);
      await check(page);
      if (role === 'homeowner') {
        await page.locator('header button').first().tap();
        await page.locator('a[href*="homeowner?mode=signup"]').first().tap();
      } else {
        await button(page, 'Need an account? Create one').tap();
      }
      await page.locator('form input[type=email]').fill(email);
      await page.locator('form input[type=password]').fill('Offline-fixture-42!');
      await page.locator('form input').first().fill('Sample Reviewer');
      await check(page);
      const create = page.locator('form button[type=submit]');
      await expect(create).toBeDisabled();
      await page.locator('form input[type=checkbox]').check();
      await create.tap();
      await expect(page.getByText(/Check your email to finish/)).toBeVisible();
      assert.equal(signups, 1);
      await check(page);
    }
    await page.waitForLoadState('networkidle');
    await page.goto('about:blank');
    await page.goto(origin + '/#/' + role);
    await page.evaluate(role => {
      localStorage.setItem('servsync.' + role + '.activeTab', 'beta');
      history.replaceState({ servsyncContractorTab: 'beta' }, '');
    }, role);
    await page.locator('form input[type=email]').fill(email);
    await page.locator('form input[type=password]').fill('Offline-fixture-42!');
    await page.locator('form button[type=submit]').tap();
    const more = button(page, 'Open more navigation');
    await expect(more).toBeVisible();
    const key = 'servsync.' + role + '.activeTab';
    if (internal) {
      await expect(page.getByTestId(role + '-beta-guide')).toBeVisible();
      await expect(page.getByText('Controlled private beta')).toBeVisible();
      await button(page, 'Open Support').tap();
      await expect(page.getByRole('heading', { name: 'ServSync support' })).toBeVisible();
      assert.deepEqual(errors, []);
      console.log('PASS', role, 'internal guide and Support');
      return;
    }
    await expect.poll(() => page.evaluate(k => localStorage.getItem(k), key)).toBe('overview');
    if (role === 'contractor') await expect(page.getByText('Free contractor account')).toBeVisible();
    await check(page);
    const navigate = async name => {
      await more.tap();
      const dialog = page.getByRole('dialog', { name: 'Navigation' });
      await expect(dialog).toBeVisible();
      await check(page);
      await dialog.getByRole('button', { name }).first().tap();
    };
    const report = button(page, 'Report bug');
    if (role === 'contractor' && !await report.isVisible()) await page.getByText('Tools & setup').tap();
    await expect(report).toBeVisible();
    await check(page);
    await report.tap();
    await expect(page.getByRole('heading', { name: 'ServSync support' })).toBeVisible();
    await expect(page.locator('select:has(option[value="feature_request"])')).toHaveValue('bug');
    await navigate(/^Support/);
    await expect(page.getByRole('heading', { name: 'ServSync support' })).toBeVisible();
    await check(page);
    await navigate(/^Trust & Safety/);
    await expect(page.locator('main')).toContainText(/safety/i);
    await navigate(/^Privacy & Data/);
    if (androidQa) {
      const card = page.locator('div.rounded-xl').filter({ has: page.getByText('Request account deletion', { exact: true }) }).last();
      await card.getByRole('button', { name: 'Open Support Request' }).tap();
      await expect(page.getByRole('heading', { name: 'ServSync support' })).toBeVisible();
      await expect(page.getByPlaceholder('Example: Add saved filters to service requests')).toHaveValue('Privacy request: account deletion');
      await expect(page.getByPlaceholder('Tell us what you want changed, what you expected, or what would make this easier.')).toHaveValue(new RegExp('I request deletion or closure of my ServSync ' + role + ' account and associated personal data'));
      assert.deepEqual(errors, []);
      console.log('PASS', role, 'Android deletion support draft and signed-out email, no send');
      return;
    }
    await button(page,'Request account deletion').tap();
    await expect(button(page, 'Confirm deletion request')).toBeDisabled();
    await button(page, 'Cancel').tap();
    await expect(button(page,'Request account deletion')).toBeVisible();
    await page.evaluate(() => {
      history.replaceState({ servsyncContractorTab: 'beta' }, '');
      history.pushState({ servsyncContractorTab: 'support' }, '');
      history.back();
    });
    if (role === 'contractor') await expect.poll(() => page.evaluate(k => localStorage.getItem(k), key)).toBe('overview');
    await check(page);
    await page.evaluate(k => localStorage.setItem(k, 'beta'), key);
    await page.waitForLoadState('networkidle');
    await page.reload();
    await expect(more).toBeVisible();
    await expect.poll(() => page.evaluate(k => localStorage.getItem(k), key)).toBe('overview');
    await check(page);
    await expect(page.getByText(/(Home|Contractor) command center/i).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.goto('about:blank');
    await page.goto(origin + '/#/beta');
    await expect(more).toBeVisible();
    await check(page);
    await expect(page.getByText(/(Home|Contractor) command center/i).first()).toBeVisible();
    assert.equal(logins, 1);
    assert.deepEqual(errors, []);
    console.log('PASS', role, fresh ? 'new' : 'existing', 'offline mobile WebKit');
  } catch (error) {
    console.error(role, fresh, (await page.locator('body').innerText()).slice(0,480), errors);
    throw error;
  } finally {
    await ctx.close();
  }
}
try {
  for (const role of ['contractor', 'homeowner']) for (const fresh of (internal || androidQa ? [false] : [true, false])) await run(role, fresh);
} finally {
  await browser.close();
}
