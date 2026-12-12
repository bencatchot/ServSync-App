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
  let editing = false;
  const scopes: string[] = [];
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin !== 'https://zpzdkoaubyjtsomccxya.supabase.co') return route.abort();
    if (editing && req.method() === 'POST' && url.pathname.endsWith('/servsync_job_expense_view'))
      scopes.push(req.postDataJSON().p_kind);
    if (editing && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) &&
        /save|submit|launch|update|send|deliver|finalize|create|delete|void/.test(url.pathname)) {
      writes.push(url.pathname);
      return route.abort();
    }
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
  previewing = false;
  editing = true;
  if (labels.includes('Preview final invoice')) {
    await button('Edit final invoice').click();
    await expect(page.getByTestId('job-editor-header')).toContainText(title!);
    await expect(page.getByTestId('contractor-financials-header-tabs')).toHaveCount(0);
    const name = page.getByLabel('Invoice title', { exact: true }).filter({visible:true}).first();
    await name.fill('Fictional unsaved invoice title');
    await button('Preview saved invoice').click();
    await button('Close PDF preview').click();
    await button('Private expenses').click();
    await button('Add expense').click();
    await page.locator('.ex-form').getByRole('button', {name:'Cancel'}).click();
    await button('Close expenses').click();
    await expect(name).toHaveValue('Fictional unsaved invoice title');
    await button('Cancel').click();
    await expect(overview).toContainText(title!);
    await expect(overview).toContainText('Job expenses');
  }
  await button('All jobs').click();
  const planning = title!.replace('legacy','planning');
  await list.getByRole('button').filter({hasText:planning}).click();
  await expect(overview).toContainText('Job expenses');
  await expect(overview).not.toContainText('Preview estimate');
  await button('Open draft').click();
  const line = page.getByLabel('Draft line item 1 description');
  await line.fill('Fictional unsaved planning edit');
  await button('Private expenses').click();
  await button('Add expense').click();
  await page.getByLabel('Amount ($)',{exact:true}).fill('3.21');
  await page.locator('.ex-form').getByRole('button',{name:'Cancel'}).click();
  await button('Close expenses').click();
  await expect(line).toHaveValue('Fictional unsaved planning edit');
  expect(scopes.slice(-2)).toEqual(['draft','draft']);
  page.once('dialog', dialog => dialog.accept());
  await button('Job overview').click();
  await expect(overview).toContainText(planning);
  await button('All jobs').click();
  await button('New Job').click();
  await expect(button('Save draft and add expense')).toBeVisible();
  await expect(page.locator('.ex-form')).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
