import { expect, test } from '@playwright/test';

// Isolated Vite module harness. No application account or network receipt.
test('closing a receipt leaves the expense panel usable, and closing the panel restores focus', async ({ page, baseURL }) => {
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL), 'Local Vite only');
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)') as (path: string) => Promise<Record<string, unknown>>;
    const react = (await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
    const dom = (await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
    const action = (await load('/src/features/expenses/DurableExpenseDrawer.tsx')).PricingExpenseAction as import('react').ComponentType<Record<string,unknown>>;
    const png = document.createElement('canvas').toDataURL().split(',')[1];
    const entry = {id:'example', created_at:'2026-12-13', purchase_date:'2026-12-13', amount_cents:1234,
      vendor:'Sample', category:'Materials', has_receipt:true};
    const client = { rpc: async (name:string) => {
      if (name === 'servsync_job_expense_view') return {data:{kind:'manage',entries:[entry],costs_cents:1234}};
      if (name === 'servsync_job_expense_receipt') return {data:{media_type:'image/png',base64:png}};
      throw Error('No writes in this test');
    }};
    const root = document.body.appendChild(document.createElement('div'));
    dom.createRoot(root).render(react.createElement(action, {client,scope:{kind:'draft',id:'sample'},recoveryKey:'fixture'}));
  });
  const add = page.getByRole('button',{name:'Add expense'});
  await add.click();
  const panel = page.getByRole('dialog',{name:'Private expenses'});
  await panel.getByLabel(/Amount/).fill('24.00');
  for (let i=0; i<2; i++) {
    await panel.getByRole('button',{name:'View receipt'}).click();
    await expect(page.getByAltText('Attached purchase receipt')).toBeVisible();
    await page.getByRole('button',{name:'Close receipt'}).click();
    await expect(panel.getByLabel(/Amount/)).toHaveValue('24.00');
  }
  await panel.getByRole('button',{name:'Close expenses'}).click();
  await expect(add).toBeFocused();
});

test('expense discovery distinguishes delay, failure, retry, revocation and stale company replies', async ({page,baseURL})=>{
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL), 'Local Vite only');
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  await page.evaluate(async()=>{
    const load = new Function('path','return import(path)');
    const react=(await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
    const dom=(await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
    const {useExpenseDiscovery,createPlanningExpenseRenderer}=await load('/src/features/expenses/mountPrivateExpenses.tsx');
    const queue:((value:unknown)=>void)[]=[];
    const client={rpc(name:string,args:{p_kind:string}){
      if(name!=='servsync_job_expense_view'||args.p_kind!=='access')throw Error('Unexpected operation');
      return {abortSignal:()=>new Promise(resolve=>queue.push(resolve))};
    }};
    const el=react.createElement;
    function Fixture({company}:{company:string}){
      const access=useExpenseDiscovery(client,company,'manager');
      return el('section',{'aria-label':'Discovery fixture'},
        el('input',{'aria-label':'Unsaved work'}),
        el('button',{onClick:()=>renderer.render(el(Fixture,{company:'second'}))},'Switch company'),
        el('output',{'data-testid':'access-result'},access.state),
        createPlanningExpenseRenderer(access,client,company,'fixture','owner')?.('plan'),
        createPlanningExpenseRenderer(access,client,company,'fixture','field_tech')?.('plan'));
    }
    const root=document.createElement('div');
    document.body.replaceChildren(root);
    for(const [label,value] of Object.entries({
      fail:{status:503,error:{code:'outage'}}, allow:{status:200,data:{kind:'access'}},
      deny:{status:200,data:{kind:'unavailable'}},
    })){
      const button=document.createElement('button');
      button.textContent=label;
      button.onclick=()=>queue.shift()?.(value);
      document.body.append(button);
    }
    const renderer=dom.createRoot(root);
    renderer.render(el(Fixture,{company:'first'}));
  });
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  const state=page.getByTestId('access-result');
  await expect(page.getByText('Checking expense access…')).toBeVisible();
  await page.getByLabel('Unsaved work').fill('Unpriced line');
  await btn('fail').click();
  await expect(btn('Add expense')).toHaveCount(0);
  await btn('Retry expense access').click();
  await expect(state).toHaveText('checking');
  await btn('allow').click();
  await expect(btn('Add expense')).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await btn('Switch company').click();
  await expect(state).toHaveText('checking');
  await btn('allow').click();
  await expect(btn('Add expense')).toHaveCount(0);
  await btn('deny').click();
  await expect(state).toHaveText('unavailable');
  await expect(btn('Retry expense access')).toHaveCount(0);
  await expect(btn('Add expense')).toHaveCount(0);
  await expect(page.getByLabel('Unsaved work')).toHaveValue('Unpriced line');
});

test('job overview starts a private entry directly and still opens history separately',async({page,baseURL})=>{
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL),'Local Vite only');
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)');
    const react=(await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
    const dom=(await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
    const {DurableExpenseDrawer}=await load('/src/features/expenses/DurableExpenseDrawer.tsx');
    const client={rpc:async(name:string,args:{p_id:string})=>{
      if (name!=='servsync_job_expense_view'||args.p_id!=='plan')throw Error('Unexpected request');
      return {data:{kind:'manage',entries:[],costs_cents:0}};
    }};
    const node=document.body.appendChild(document.createElement('div'));
    dom.createRoot(node).render(react.createElement(DurableExpenseDrawer,{client,scope:{kind:'draft',id:'plan'},
      recoveryKey:'fixture',overview:true}));
  });
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await expect(page.getByRole('heading',{name:'Expenses (0)'})).toBeVisible();
  await btn('Add expense').click();
  await expect(page.getByLabel(/Amount/)).toBeVisible();
  await btn('Close expenses').click();
  await btn('View job expenses').click();
  await expect(btn('Add expense')).toBeVisible();
  await expect(page.getByLabel(/Amount/)).toHaveCount(0);
});
