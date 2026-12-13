import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {expect,test,type Page} from '@playwright/test';
const fixtureDir=process.env.EXPENSE_SANDBOX_FIXTURE_DIR;
test.skip(!fixtureDir,'Explicit fictional Sandbox fixtures required.');
const fixture=fixtureDir ? JSON.parse(readFileSync(`${fixtureDir}/fixtures.json`,'utf8')) : null;
async function login(page:Page,actor:'owner'|'office'|'tech') {
  expect(fixture.marker).toMatch(/^expense-phase1-[0-9a-f-]{36}$/);
  expect(fixture.actors[actor].email).toMatch(/@example\.invalid$/);
  await page.route(/https:\/\/[^/]+\.supabase\.co\//,route=>{
    if(new URL(route.request().url()).hostname!=='zpzdkoaubyjtsomccxya.supabase.co') return route.abort();
    return route.continue();
  });
  await page.goto('/#/contractor');
  const main=page.getByRole('main');
  await main.getByLabel(/^Email$/).fill(fixture.actors[actor].email);
  await main.getByLabel(/^Password$/).fill(fixture.actors[actor].password);
  await main.getByRole('button',{name:/^Sign in$/}).click();
  await expect(page.getByRole('button',{name:'Work',exact:true}).filter({visible:true}).first()).toBeVisible({timeout:60000});
}
async function financials(page:Page) {
  if((page.viewportSize()?.width??1280)<768) await page.getByRole('button',{name:'Open more navigation',exact:true}).click();
  await page.getByRole('button',{name:'Financials',exact:true}).filter({visible:true}).click();
  await expect(page.getByTestId('contractor-financials-header-tabs')).toBeVisible();
  if(!await page.getByTestId('contractor-expenses-workspace').isVisible()) {
    await page.getByRole('button',{name:/^Expenses Private job/}).click();
  }
  await expect(page.getByTestId('contractor-expenses-workspace')).toBeVisible();
}
async function scope(page:Page,kind:'job'|'estimate') {
  await page.getByLabel('Job or estimate').selectOption(`${kind}:${fixture[kind]}`);
  await page.getByRole('button',{name:'Private expenses',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Job expenses',exact:true})).toBeVisible();
}
test('normal Financials entry saves private photo, survives reload, follows linked job, and office can read',async({page,browser})=>{
  const vendor=`Fictional browser ${randomUUID()}`;
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/xp8AAAAASUVORK5CYII=','base64');
  await login(page,'owner');await financials(page);await scope(page,'estimate');
  await page.getByRole('button',{name:'Add expense',exact:true}).click();
  await page.getByLabel('Amount ($)',{exact:true}).fill('12.34');
  await page.getByLabel('Vendor').fill(vendor);
  await page.getByLabel('Choose receipt photo',{exact:true}).setInputFiles({name:'fictional.png',mimeType:'image/png',buffer:image});
  await page.getByRole('button',{name:'Record expense',exact:true}).click();
  await expect(page.getByText(vendor,{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'Work',exact:true}).filter({visible:true}).first()).toBeVisible({timeout:60000});
  await financials(page);await scope(page,'job');
  const entry=page.locator('article').filter({has:page.getByText(vendor,{exact:true})});
  await expect(entry).toHaveCount(1);
  await entry.getByRole('button',{name:'View receipt',exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('img',{name:'Attached purchase receipt'})).toBeVisible();
  expect(await page.getByRole('img',{name:'Attached purchase receipt'}).evaluate((img:HTMLImageElement)=>img.complete && img.naturalWidth===1)).toBe(true);
  await page.getByRole('button',{name:'Close receipt',exact:true}).click();
  expect(await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('servsync.expense.pending:')))).toEqual([]);
  const context=await browser.newContext();const office=await context.newPage();
  await login(office,'office');await financials(office);await scope(office,'estimate');
  await expect(office.getByText(vendor,{exact:true})).toHaveCount(1);
  await context.close();
});

async function jobDetails(page:Page) {
  await page.getByRole('button',{name:'Work',exact:true}).filter({visible:true}).first().click();
  await expect(page.getByTestId('contractor-work-dashboard').or(page.getByText('Recent jobs',{exact:true}))).toBeVisible({timeout:30000});
  if(await page.getByTestId('contractor-jobs-summary-active-jobs').isVisible()) await page.getByTestId('contractor-jobs-summary-active-jobs').click();
  await page.getByText('Fictional expense estimate',{exact:true}).locator('xpath=ancestor::div[.//button[normalize-space(.)="View Job" or normalize-space(.)="Continue Job" or normalize-space(.)="Continue Work"]][1]').getByRole('button',{name:/^(View Job|Continue Job|Continue Work)$/}).click();
  await page.getByRole('button',{name:'Private expenses',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Record an expense',exact:true})).toBeVisible();
}
for(const failure of ['before','after'] as const) {
  test(`assigned tech normal Job Details: ${failure}-commit lost response is retried once; reopen and reload block blind resubmit`,async({page})=>{
    await login(page,'tech');await jobDetails(page);
    const requests:string[]=[];let interrupted=false;
    await page.route('**/rest/v1/rpc/servsync_job_expense_submit',async route=>{
      requests.push(route.request().postDataJSON().p_request_id);
      if(!interrupted){interrupted=true;if(failure==='after') {const response=await route.fetch();expect(response.ok()).toBe(true);}await route.abort();}
      else await route.continue();
    });
    await page.getByLabel('Amount ($)',{exact:true}).fill('2.34');
    await page.getByLabel('Vendor').fill(`Fictional lost ${failure} ${randomUUID()}`);
    await page.getByRole('button',{name:'Record expense',exact:true}).click();
    await expect(page.getByRole('button',{name:'Retry same expense'})).toBeVisible();
    await page.getByRole('button',{name:'Retry same expense'}).click();
    await expect(page.getByRole('status').filter({hasText:'Expense recorded.'})).toBeVisible();
    expect(requests).toHaveLength(2);expect(requests[0]).toBe(requests[1]);
    await expect(page.getByText(/Recorded expenses|Recorded direct costs|View receipt|Estimate less recorded costs/)).toHaveCount(0);
    interrupted=false;
    await page.getByLabel('Amount ($)',{exact:true}).fill('3.45');
    await page.getByRole('button',{name:'Record expense',exact:true}).click();
    await expect(page.getByRole('button',{name:'Retry same expense'})).toBeVisible();
    await page.getByRole('button',{name:'Close expenses',exact:true}).click();
    await page.getByRole('button',{name:'Private expenses',exact:true}).click();
    await expect(page.getByText(/A previous submission could not be confirmed/)).toBeVisible();
    await expect(page.getByLabel('Amount ($)',{exact:true})).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button',{name:'Work',exact:true}).filter({visible:true}).first()).toBeVisible({timeout:60000});
    await jobDetails(page);
    await expect(page.getByText(/A previous submission could not be confirmed/)).toBeVisible();
    const pending=await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('servsync.expense.pending:')).map(([,value])=>value));
    expect(pending).toEqual([requests[2]]);
    await expect(page.getByText(/Recorded expenses|Recorded direct costs|View receipt|Estimate less recorded costs/)).toHaveCount(0);
  });
}
