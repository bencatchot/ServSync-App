import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Opt-in. Use an isolated build of the protected branch with the Phase 1 fictional
// owner and the completed job described in tests/work/job-workspace.test.ts.
const dir = process.env.EXPENSE_SANDBOX_FIXTURE_DIR;
const title = process.env.FICTIONAL_WORKSPACE_JOB;
test.skip(!dir || !title, 'Requires explicitly staged fictional Sandbox work.');

test('Overview displays the saved schedule and previews only existing PDFs without mutations', async ({page,baseURL}) => {
  expect(baseURL).toMatch(/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/);
  expect(title).toMatch(/^Fictional workspace [0-9a-f]{8} legacy$/);
  const fixture = JSON.parse(readFileSync(dir + '/fixtures.json','utf8'));
  expect(fixture.marker).toMatch(/^expense-phase1-[0-9a-f-]{36}$/);
  const owner = fixture.actors.owner;
  expect(owner.email).toMatch(/@example\.invalid$/);
  const writes: string[] = [];
  let previewing = false;
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin !== 'https://zpzdkoaubyjtsomccxya.supabase.co') return route.abort();
    if (previewing && !['GET','HEAD','OPTIONS'].includes(req.method())) {
      writes.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto('/#/contractor');
  const main = page.getByRole('main');
  await main.getByLabel(/^Email$/).fill(owner.email);
  await main.getByLabel(/^Password$/).fill(owner.password);
  await main.getByRole('button',{name:/^Sign in$/}).click();
  const button = (name:string) => page.getByRole('button',{name,exact:true}).filter({visible:true}).first();
  await button('Work').click({timeout:60000});
  await button('Job workspace preview').click();
  const list = page.getByTestId('job-workspace-list');
  await list.getByRole('button').filter({hasText:title}).click();
  const overview = page.getByTestId('job-workspace-overview');
  await expect(overview).toContainText('Job expenses');
  await expect(overview).not.toContainText(title!.replace('legacy','planning'));
  const labels = ['Preview estimate','View deposit invoice'];
  if (await button('Preview final invoice').isVisible()) labels.push('Preview final invoice');
  else await expect(overview).toContainText('Review final invoice · $800.00');
  previewing = true;
  for (const name of labels) {
    await button(name).click();
    await button('Close PDF preview').click();
    await expect(overview).toBeVisible();
    await expect(overview).toContainText(title!);
  }
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
