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
  const history = page.getByRole('button',{name:'View job expenses'});
  await expect(history).toContainText('(1)');
  await history.click();
  await expect(panel.getByRole('button',{name:'View receipt'})).toBeVisible();
  await expect(panel.getByLabel(/Amount/)).toHaveCount(0);
  await panel.getByRole('button',{name:'Close expenses'}).click();
  await expect(history).toBeFocused();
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
  await expect(page.getByText(/unavailable for this account/)).toHaveCount(1);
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
  await expect(btn('View job expenses')).toContainText('(0)');
  await btn('Add expense').click();
  await expect(page.getByLabel(/Amount/)).toBeVisible();
  await btn('Close expenses').click();
  await btn('View job expenses').click();
  await expect(page.getByRole('dialog').getByRole('button',{name:'Add expense'})).toBeVisible();
  await expect(page.getByLabel(/Amount/)).toHaveCount(0);
});

test('Work opens the selected active plan directly and keeps identical titles separate',async({page,baseURL})=>{
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL),'Local Vite only');
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)');
    const react=(await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
    const dom=(await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
    const {JobWorkspace}=await load('/src/features/work/JobWorkspace.tsx');
    const company=crypto.randomUUID();
    const data=['Main','Rental'].map(property=>({
      id:crypto.randomUUID(),contractor_id:company,subject_type:'local_contact',title:'Repair',
      property_display_snapshot:property,subject_display_name_snapshot:'Fictional '+property,
      status:'active',intended_output:null,work_format:'standard',legacy_inspection_id:null,
      launched_output_type:null,launched_estimate_id:null,launched_job_id:null,launched_invoice_id:null,
      launched_estimate_id_snapshot:null,launched_job_id_snapshot:null,launched_invoice_id_snapshot:null,
      launched_at:null,created_at:'2026-10-01T00:00:00Z',updated_at:'2026-10-01T00:00:00Z',
    }));
    const query={select:()=>query,in:()=>query,order:()=>query,data};
    const client={from:(table:string)=>{if(table!=='contractor_work_drafts') throw Error();return query;}};
    const el=react.createElement;
    const node=document.body.appendChild(document.createElement('div'));
    const renderer=dom.createRoot(node);
    const resume=(target:{draftId:string})=>renderer.render(
      el('p',null,target.draftId===data[1].id?'Editing Rental':'Wrong job'));
    function navigate(location:{selected:string; search:string; filter:string}){
      renderer.render(el(JobWorkspace,{location,navigate,resume,client,contractor:{id:company},
        tools:{},manager:true,billing:true,capabilities:{contractorId:company,canReadDrafts:true,canPersistDraft:true},
        jobs:[],invoices:[],estimates:[],items:{},connections:[],locals:[]}));
    }
    navigate({selected:'',search:'',filter:'all'});
  });
  await page.getByRole('button',{name:/Fictional Rental/}).click();
  await expect(page.getByText('Editing Rental')).toBeVisible();
  await expect(page.getByRole('button',{name:'Scope & Pricing'})).toHaveCount(0);
});

test('Work → job closeout saves and reopens a private owner plan without exposing it to the office', async ({ page, baseURL }) => {
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL),'Local Vite only');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
  await page.goto('/');
  const flag = await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const react = (await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
    const dom = (await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
    const { JobWorkspace } = await load('/src/features/work/JobWorkspace.tsx');
    const { createPrivateExpenseRenderer, jobCloseoutPreviewEnabled } = await load('/src/features/expenses/mountPrivateExpenses.tsx');
    if (!jobCloseoutPreviewEnabled('http://127.0.0.1:54321')) return false;
    if (jobCloseoutPreviewEnabled('https://uqgtheclhxqlnjpfmheq.supabase.co') ||
      jobCloseoutPreviewEnabled('https://bdytwgejqnlblhrnqxkp.supabase.co')) throw Error('Preview cannot target Production or Demo');
    const company = 'company-fictional';
    const el = react.createElement;
    const estimate = { id:'quote-fixture', contractor_id:company, title:'Fictional porch job', status:'accepted',
      total_cents:250000, subtotal_cents:250000, line_items:[{ id:'line-fixture', unit_price_cents:250000 }] };
    const invoice = { id:'progress-fixture', contractor_id:company, title:'Progress invoice', estimate_id:estimate.id,
      invoice_number:'F-01', invoice_type:'progress', status:'partially_paid', total_cents:250000,
      amount_paid_cents:100000, tax_cents:0, discount_cents:0,subtotal_cents:250000,line_items:estimate.line_items };
    let role:'owner'|'office'|'homeowner' = 'owner';
    let fail=true;
    let saved: Record<string,unknown> | undefined;
    const client = { rpc: async (name: string, args:Record<string,unknown>) => {
      if (args.p_id !== estimate.id) throw Error('Not this fictional job');
      if (name === 'servsync_job_expense_view') return { data:{ kind:'manage', costs_cents:48000, entries:[] } };
      if (name !== 'servsync_owner_job_plan' || role !== 'owner') throw Error('Not an allowed owner request');
      if (args.p_action === 'read') return { data:saved ?? {kind:'empty'} };
      if (args.p_action !== 'save' || args.p_revision !== (saved?.revision ?? 0)) throw Error('Stale or unsupported write');
      if(fail){fail=false;throw Error('Temporary outage');}
      saved = { kind:'plan', revision:Number(args.p_revision)+1,
        materials_cents:args.p_materials_cents, labor_hours_hundredths:args.p_labor_hours_hundredths,
        labor_rate_cents:args.p_labor_rate_cents };
      return {data:saved};
    } };
    const node = document.body.appendChild(document.createElement('div'));
    const root = dom.createRoot(node);
    let location = { owner:company, selected:'', search:'', filter:'all' };
    function navigate(next: typeof location) {
      location = next;
      const renderExpenses = createPrivateExpenseRenderer(client, company, 'fictional-actor', role, 'http://127.0.0.1:54321');
      root.render(el('main',null,el('button',{ onClick:()=>{ role='office'; navigate(location); } },'Switch to office'),
        el('button',{onClick:()=>{role='homeowner';navigate(location);}},'Check homeowner renderer'),
        el(JobWorkspace,{ location,navigate,client,renderExpenses,contractor:{ id:company },tools:{},
          manager:true,billing:true,capabilities:{},jobs:[],invoices:[invoice],estimates:[estimate],items:{},connections:[],locals:[] })));
    }
    navigate(location);
    return true;
  });
  test.skip(!flag, 'Set VITE_SERVSYNC_DEV_JOB_EXPENSES=true and VITE_SERVSYNC_JOB_CLOSEOUT_PREVIEW=true on the local Vite server');
  await page.getByRole('button', {name:/Fictional porch job/}).click();
  await expect(page.getByRole('region',{name:'Customer documents'})).toBeVisible();
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  await expect(page.getByRole('button',{name:'Preview estimate'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Preview progress invoice'})).toBeVisible();
  await page.getByRole('button',{name:'Close Preview'}).click();
  const summary = page.getByRole('region',{name:'Job costs and profit'});
  const closeout = page.getByRole('button',{name:/Job costs & profit/});
  await expect(summary).toHaveCount(0);
  await closeout.click();
  await expect(summary).toBeVisible();
  await summary.getByRole('button',{name:'Labor and materials'}).click();
  await summary.getByRole('button',{name:'Save estimated costs',exact:true}).click();
  await expect(summary.getByLabel('Materials ($)',{exact:true})).toBeFocused();
  await expect(summary.getByText('Required. Enter 0 for none.')).toHaveCount(3);
  await summary.getByLabel('Materials ($)',{exact:true}).fill('502.51');
  await summary.getByLabel('Labor hours',{exact:true}).fill('21');
  await summary.getByLabel('Business cost per hour ($)',{exact:true}).fill('75');
  await expect(summary.getByText('$422.49',{exact:true})).toBeVisible();
  await summary.getByRole('button',{name:'Back to costs'}).click();
  await summary.getByText('Billing and collections to date').click();
  await expect(summary.getByText('$520.00',{exact:true})).toBeVisible();
  await expect(summary.getByText('$480.00',{exact:true})).toBeVisible();
  await summary.getByRole('button',{name:'Save estimated costs',exact:true}).click();
  await expect(summary).toContainText('Save not confirmed');
  await summary.getByRole('button',{name:'Retry save'}).click();
  await expect(summary.getByRole('status',{name:''}).filter({hasText:'Estimated costs saved privately.'})).toBeVisible();
  await page.getByRole('button',{name:'Close job costs'}).click();
  await page.getByRole('button',{name:'Back to Work',exact:true}).click();
  await expect(summary).toHaveCount(0);
  await page.getByRole('button', {name:/Fictional porch job/}).click();
  await closeout.click();
  await summary.getByRole('button',{name:'Labor and materials'}).click();
  await expect(summary.getByLabel('Materials ($)',{exact:true})).toHaveValue('502.51');
  await expect(summary.getByLabel('Labor hours',{exact:true})).toHaveValue('21');
  await expect(summary.getByLabel('Business cost per hour ($)',{exact:true})).toHaveValue('75');
  await expect(summary.getByRole('button',{name:'Estimated costs saved',exact:true})).toBeDisabled();
  await summary.getByRole('button',{name:'Back to costs'}).click();
  await summary.getByRole('button',{name:'Review recorded expenses'}).click();
  await page.getByRole('button',{name:'Close expenses',exact:true}).click();
  await expect(summary.getByRole('button',{name:'Review recorded expenses'})).toBeFocused();
  await summary.getByRole('button',{name:'Labor and materials'}).click();
  await expect(summary.getByLabel('Materials ($)',{exact:true})).toHaveValue('502.51');
  await page.getByRole('button',{name:'Close job costs'}).click();
  await page.getByRole('button',{name:'Switch to office',exact:true}).click();
  await expect(summary).toHaveCount(0);
  await expect(closeout).toHaveCount(0);
  await expect(page.getByRole('button',{name:'View job expenses',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Check homeowner renderer'}).click();
  await expect(page.getByRole('button',{name:'View job expenses'})).toHaveCount(0);
  await expect(closeout).toHaveCount(0);
});
