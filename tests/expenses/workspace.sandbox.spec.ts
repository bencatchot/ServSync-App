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
    if (url.origin === new URL(baseURL!).origin) {
      if (url.pathname.startsWith('/api/')) { writes.push(url.pathname); return route.abort(); }
      return route.continue();
    }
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
  const propertyLabel = overview.getByTestId('job-overview-property');
  await expect(propertyLabel).toContainText('Fictional workshop');
  await expect(overview).not.toContainText('Preview estimate');
  await expect(overview.getByRole('heading', { name: planning, exact: true })).toBeFocused();
  await expect(button('Scope & Pricing')).toBeInViewport({ ratio: 1 });
  await button('Scope & Pricing').click();
  await expect(page.getByTestId('durable-draft-launch-confirmation')).toHaveCount(0);
  await expect(page.getByLabel('Job title',{exact:true})).toHaveValue(planning);
  await expect(page.getByLabel('Scope of work',{exact:true})).toBeEditable();
  await button('Job overview').click();
  await expect(propertyLabel).toContainText('Fictional workshop');
  // Simulate a connected property without changing a real connection or its permissions.
  // Keep the original authenticated planning read and replace only the browser response.
  const homeowner = '00000000-0000-4000-8000-000000000501';
  const rental = '00000000-0000-4000-8000-000000000502';
  const home = { id: rental, nickname: 'Private rental', address_line1: 'Private lane' };
  const other = { id: 'other', nickname: 'Wrong home', address_line1: 'Wrong lane' };
  const active = { homeowner_user_id: homeowner, status: 'active',
    permissions: { share_home_overview: true, share_address: true } };
  const draftRoute = '**/rest/v1/rpc/servsync_get_work_draft';
  const sharingRoute = '**/rest/v1/rpc/servsync_contractor_connected_homeowners?*';
  for (const [connection, expected] of [
    [{ ...active, homes: [other, { ...home, share_address: false }] }, 'Private rental'],
    [{ ...active, status: 'revoked', homes: [home] }, ''],
    [{ ...active, homes: [other] }, ''],
    [{ ...active, permissions: {}, homes: [home] }, ''],
  ] as const) {
    await button('All jobs').click();
    await page.route(draftRoute, async route => {
      const response = await route.fetch();
      const envelope = await response.json();
      Object.assign(envelope.draft, { subject_type: 'connected_homeowner', homeowner_user_id: homeowner,
        home_id: rental, local_home_id: null, local_contact_id: null, property_display_snapshot: 'Stale snapshot' });
      await route.fulfill({ response, json: envelope });
    }, { times: 1 });
    await page.route(sharingRoute, route => route.fulfill({ json: connection }), { times: 1 });
    const sharing = page.waitForResponse(sharingRoute);
    await list.getByRole('button').filter({hasText:planning}).click();
    const response = await sharing;
    expect(new URL(response.url()).searchParams.get('homeowner_user_id')).toBe('eq.' + homeowner);
    await response.finished();
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    if (expected) await expect(propertyLabel).toHaveText(expected);
    else await expect(propertyLabel).toHaveCount(0);
    await expect(overview).not.toContainText(/Wrong home|Wrong lane|Private lane|Stale snapshot/);
  }
  await button('All jobs').click();
  await list.getByRole('button').filter({hasText:planning}).click();
  await expect(propertyLabel).toContainText('Fictional workshop');
  await button('Scope & Pricing').click();
  const line = page.getByLabel('Draft line item 1 description');
  await line.fill('Fictional unsaved planning edit');
  const price = page.getByLabel('Draft line item 1 unit price');
  await price.fill('120');
  await page.getByLabel('Scope of work',{exact:true}).fill('Replace the faucet.');
  const terms = page.getByRole('textbox',{name:'Terms',exact:true});
  await terms.fill('Payment on completion.');
  for (const kind of ['estimate','invoice']) {
    await button('Send as ' + kind).click();
    const review = page.getByRole('dialog',{name:'Review ' + kind});
    await expect(review).toContainText('Payment on completion.');
    await review.getByRole('button',{name:'Cancel'}).click();
    await expect(terms).toHaveValue('Payment on completion.');
    await expect(price).toHaveValue('120');
  }
  const next = await page.getByTestId('draft-compact-line').count() + 1;
  await button('Add blank line').click();
  const description = page.getByLabel('Draft line item ' + next + ' description');
  await expect(description).toBeFocused();
  await button('Preview estimate').click();
  await button('Close PDF preview').click();
  const extraPrice = page.getByLabel('Draft line item ' + next + ' unit price');
  await extraPrice.fill('25');
  await button('Preview estimate').click();
  await expect(description).toBeFocused();
  await expect(description).toHaveAttribute('aria-invalid','true');
  await expect(description).toHaveAccessibleDescription(new RegExp('Line ' + next + '.*description'));
  await expect(extraPrice).toHaveValue('25');
  await button('Remove draft line ' + next).click();
  const tools = page.getByRole('group',{name:'Line item tools and expenses'});
  const expense = tools.getByRole('button',{name:'Add expense',exact:true});
  await expect(tools.getByRole('button',{name:'Price Book'})).toBeVisible();
  await expect(tools.getByRole('button',{name:'Use template'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Add expense',exact:true})).toHaveCount(1);
  await expect(expense).toHaveAccessibleDescription(/Private job expense/);
  await expense.evaluate(el => el.scrollIntoView({block:'center'}));
  await expect(expense).toBeInViewport({ratio:1});
  const position = (await expense.boundingBox())!;
  expect(position.height).toBeGreaterThanOrEqual(44);
  expect(await tools.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expense.press('Enter');
  await page.getByLabel('Amount ($)',{exact:true}).fill('3.21');
  await page.locator('.ex-form').getByRole('button',{name:'Cancel'}).click();
  await button('Close expenses').click();
  await expect(expense).toBeFocused();
  expect(Math.abs((await expense.boundingBox())!.y - position.y)).toBeLessThan(2);
  await expect(terms).toHaveValue('Payment on completion.');
  await expect(price).toHaveValue('120');
  await expect(line).toHaveValue('Fictional unsaved planning edit');
  expect(scopes.at(-1)).toBe('draft');
  page.once('dialog', dialog => dialog.accept());
  await button('Job overview').click();
  await expect(overview).toContainText(planning);
  await button('All jobs').click();
  await button('New Job').click();
  const start = page.getByTestId('new-job-start');
  const customer = page.getByTestId('durable-draft-customer');
  const property = page.getByTestId('durable-draft-property');
  const jobTitle = page.getByLabel('Job title',{exact:true});
  const scope = page.getByLabel(/What needs doing/);
  await expect(start).toBeVisible();
  await expect(main).not.toContainText(/Private expenses|Draft total|Save Draft|Private Draft|Draft title/i);
  await expect(page.locator('.ex-form')).toHaveCount(0);
  await expect(property).toHaveCount(0);
  await button('Create job').click();
  await expect(customer).toBeFocused();
  await expect(start.getByRole('alert')).toContainText('Choose a customer');
  await customer.fill(title!.replace(' legacy',''));
  await page.getByRole('option').filter({hasText:title!.replace(' legacy','')}).click();
  const selectedProperty = await property.inputValue();
  expect(selectedProperty).toBeTruthy();
  await button('Create job').click();
  await expect(jobTitle).toBeFocused();
  await expect(start.getByRole('alert')).toHaveText('Enter a job title.');
  await button('Repair').click();
  await expect(jobTitle).toHaveValue('Repair');
  await expect(scope).toHaveValue('');
  await scope.fill('Fictional valve');
  await button('Installation').click();
  await jobTitle.fill('Fictional installation');
  await button('Add new customer').click();
  await page.getByTestId('local-customer-creation-form').getByRole('button',{name:'Cancel'}).first().click();
  await expect(property).toHaveValue(selectedProperty);
  await expect(jobTitle).toHaveValue('Fictional installation');
  await expect(scope).toHaveValue('Fictional valve');
  await button('Clear customer selection').click();
  await expect(property).toHaveCount(0);
  await button('Create job').click();
  await expect(customer).toBeFocused();
  await expect(main).not.toContainText(/Draft title/i);
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // No write reaches Sandbox. A rejection is safe to retry. A lost reply is not.
  await customer.fill(title!.replace(' legacy',''));
  await page.getByRole('option').filter({hasText:title!.replace(' legacy','')}).click();
  let attempts=0;
  await page.route('**/rest/v1/rpc/servsync_save_work_draft', route => {
    if (route.request().method()!=='POST') return route.fallback();
    if (++attempts===1) return route.fulfill({status:400,contentType:'application/json',
      body:JSON.stringify({code:'P0001',message:'DRAFT_INVALID'})});
    return route.abort();
  });
  await button('Create job').click();
  await expect(start.getByRole('alert')).toContainText('wasn’t saved');
  await expect(jobTitle).toHaveValue('Fictional installation');
  await expect(property).toHaveValue(selectedProperty);
  await expect(scope).toHaveValue('Fictional valve');
  await jobTitle.press('Enter');
  await expect(start.getByRole('alert')).toContainText('couldn’t confirm');
  await expect(button('Create job')).toBeDisabled();
  await jobTitle.press('Enter');
  await expect(jobTitle).toHaveValue('Fictional installation');
  expect(attempts).toBe(2);
  expect(writes).toEqual([]);
});
