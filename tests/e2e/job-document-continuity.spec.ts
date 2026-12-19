import { expect, test } from '@playwright/test';
test.use({browserName:'webkit'});
// Real Work components with the host's create/adopt callbacks and record updates simulated in memory.
for (const mobile of [false, true]) test.describe(mobile ? 'phone' : 'desktop', () => {
  test.use(mobile ? { isMobile:true, hasTouch:true, viewport:{width:390,height:844} }
    : {viewport:{width:1280,height:960}});
  test('Work keeps the same job document from pricing through completion without an expense', async ({ page, baseURL }, info) => {
    test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL), 'Local Vite only');
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
    await page.goto('/');
    const enabled = await page.evaluate(async () => {
      const load = new Function('path','return import(path)');
      const {default:React} = await load('/node_modules/.vite/deps/react.js');
      const {default:dom} = await load('/node_modules/.vite/deps/react-dom_client.js');
      const {JobWorkspace} = await load('/src/features/work/JobWorkspace.tsx');
      const {ContractorDraftComposer} = await load('/src/features/drafts/ContractorDraftComposer.tsx');
      const {createBlankSharedDraftComposerDraft} = await load('/src/features/drafts/draftComposerMappings.ts');
      const {createPrivateExpenseRenderer,createPlanningExpenseRenderer,jobCloseoutPreviewEnabled} =
        await load('/src/features/expenses/mountPrivateExpenses.tsx');
      const backend = 'http://127.0.0.1:54321';
      if (!jobCloseoutPreviewEnabled(backend)) return false;
      const el = React.createElement;
      const node = document.createElement('main');
      node.style.cssText = 'max-width:1024px;margin:auto;padding:16px';
      document.body.replaceChildren(node);
      const root = dom.createRoot(node);
      const company = crypto.randomUUID(), jobId = crypto.randomUUID(), planId = crypto.randomUUID();
      const contractor = {id:company,business_name:'Harbor Home Services'};
      const customers = [{key:'local:sample',subjectType:'local',customerId:'sample',label:'Taylor Sample',
        statusLabel:'Local',properties:[]}];
      const query = {select:()=>query,in:()=>query,order:()=>query,data:[]};
      const client = {
        from:(table:string) => { if (table!=='contractor_work_drafts') throw Error(table); return query; },
        rpc:async (name:string,args:Record<string,string>) => {
          if (args.p_id !== (args.p_kind === 'job' ? jobId : planId)) throw Error('Wrong job');
          if (name === 'servsync_job_expense_view') return {data:{kind:'manage',entries:[],costs_cents:0}};
          if (name === 'servsync_owner_job_plan' && args.p_action === 'read') return {data:{kind:'empty'}};
          throw Error('No writes in this fixture');
        },
      };
      const renderExpenses = createPrivateExpenseRenderer(client,company,'fictional','owner',backend);
      const planning = createPlanningExpenseRenderer({enabled:true},client,company,'fictional','owner',backend);
      let draft = createBlankSharedDraftComposerDraft();
      let phase = 'list';
      let location = {owner:company,selected:'',filter:'all',search:''};
      function navigate(next:typeof location) { location = next; render(); }
      function change(next:typeof draft) { draft = next; render(); }
      function render() {
        if (phase === 'pricing') return root.render(el(ContractorDraftComposer,{
          draft,customerOptions:customers,onChange:change,canSave:true,canViewPriceBook:true,
          previewBusinessName:contractor.business_name,actionBarExtra:planning(planId,true),jobLabels:true,
          pricing:{estimate:true,invoice:true,job:true,tools:{billing:true,renderSchedule:()=>null},
            prepare:(kind:string)=>{
              if (kind!=='job') throw Error('Unexpected document');
              phase='draft';
              navigate({...location,selected:'job:'+jobId});
            }},
        }));
        const job = {id:jobId,contractor_id:company,name:draft.title,summary:draft.scope,
          local_contact_id:'sample',job_status:phase,status:'draft',job_type:'service_visit',rooms_with_findings:[],updated_at:'2026-12-11'};
        const line = {id:'work',inspection_id:jobId,contractor_id:company,title:'Install faucet',quantity:1,
          unit_price_cents:12000,billable:true,billing_status:'unbilled',completion_status:phase==='completed'?'completed':'open',
          internal_notes:'INTERNAL FIXTURE NOTE'};
        root.render(el(JobWorkspace,{location,navigate,client,contractor,tools:{},manager:true,billing:true,
          closeJob:async(selected:typeof job)=>{
            if(selected.id!==jobId) throw Error('Wrong job closed');
            node.dataset.closed=String(Number(node.dataset.closed || 0)+1);
            phase='completed'; render();
          },
          canCreateInvoice:true,reviewPartial:(selected:typeof job)=>{
            if(selected.id===jobId) node.dataset.reviewed='yes';
          },
          start:()=>{ phase='pricing'; render(); },renderExpenses,
          capabilities:{contractorId:company,canReadDrafts:true,canPersistDraft:true},
          jobs:phase==='list'?[]:[job],estimates:[],invoices:[],items:{[jobId]:[line]},connections:[],
          locals:[{id:'sample',contractor_id:company,display_name:'Taylor Sample'}]}));
      }
      Object.assign(window,{setFixtureStatus:(state:string)=>{phase=state;render();}});
      render();
      return true;
    });
    test.skip(!enabled,'Requires local expense and closeout flags');
    const button = (name:string) => page.getByRole('button',{name,exact:true});
    const banner = page.getByTestId('job-document-banner');
    const closeout = page.getByRole('button',{name:/Job costs & profit/});
    const status = (value:string) => page.evaluate(next =>
      (window as unknown as {setFixtureStatus:(value:string)=>void}).setFixtureStatus(next), value);
    const capture = async (name:string) => {
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({path:info.outputPath(name+'.png'),fullPage:true});
    };
    await button('New Job').click();
    await page.getByTestId('durable-draft-customer').fill('Taylor');
    await page.getByRole('option',{name:/Taylor/}).click();
    await page.getByLabel('Job title',{exact:true}).fill('Faucet replacement');
    await page.getByLabel('Scope of work',{exact:true}).fill('Replace the kitchen faucet and test for leaks.');
    await capture('new');
    await expect(button('Create job')).toHaveCount(0);
    await expect(button('Price Book')).toBeVisible();
    await page.getByLabel(/line item 1 description/i).fill('Install faucet');
    await page.getByLabel(/line item 1 unit price/i).fill('120');
    const check = async (name:string, stage:string) => {
      await expect(banner).toContainText('Harbor Home Services');
      await expect(banner).toContainText(stage);
      await expect(button('Back to Work')).toHaveCount(1);
      await expect(button('Add expense')).toHaveCount(1);
      await expect(button('View job expenses')).toContainText('(0)');
      await expect(closeout).toBeVisible();
      await expect(page.getByLabel('Materials ($)',{exact:true})).toBeHidden();
      await expect(page.getByRole('heading',{name:'Line items',exact:true})).toBeVisible();
      if (name !== 'planning') {
        await expect(button('Job details')).toBeVisible();
        await expect(page.getByText('Install faucet',{exact:true})).toBeVisible();
        await expect(page.getByText('Taylor Sample',{exact:true})).toBeVisible();
        await expect(page.getByText('Replace the kitchen faucet and test for leaks.')).toBeVisible();
        await expect(page.getByText('INTERNAL FIXTURE NOTE')).toHaveCount(0);
      }
      await capture(name);
      const box = await banner.boundingBox();
      return [box?.x,box?.y,box?.width];
    };
    await button('Done').click();
    const header = await check('planning','Unsent');
    await button('Add expense').click();
    await expect(page.getByRole('dialog').getByLabel(/Amount/)).toBeVisible();
    await button('Close expenses').click();
    await expect(page.getByLabel(/line item 1 description/i)).toHaveValue('Install faucet');
    await closeout.click();
    await expect(page.getByRole('region',{name:'Job costs and profit'}).getByText('Recorded expenses',{exact:true})).toBeVisible();
    await button('Close job costs').click();
    await page.getByText('More job tools').click();
    await page.getByText('Field work · Optional').click();
    await button('Start field work').click();
    expect(await check('saved','Planning')).toEqual(header);
    await button('Add expense').click();
    await expect(page.getByRole('dialog').getByLabel(/Amount/)).toBeVisible();
    await button('Close expenses').click();
    await expect(button('Add expense')).toBeFocused();
    await status('in_progress');
    expect(await check('active','In Progress')).toEqual(header);
    await button('Back to Work').click();
    await page.getByRole('button',{name:/Faucet replacement/}).click();
    expect(await check('reopened','In Progress')).toEqual(header);
    await expect(button('Review partial invoice')).toHaveCount(0);
    const actions=page.getByRole('region',{name:'Job actions'});
    await expect(actions.getByRole('button',{name:/Job costs & profit/})).toBeVisible();
    await actions.getByRole('button',{name:'Close job',exact:true}).click();
    const review=page.getByRole('dialog',{name:'Review job before closing'});
    await expect(review).toContainText('No invoice issued');
    await expect(review).toContainText('Some work items are open');
    await button('Cancel').click();
    await expect(banner).toContainText('In Progress');
    await button('Close job').click();
    await button('Confirm close').click();
    await expect(page.locator('main')).toHaveAttribute('data-closed','1');
    await expect(button('Close job')).toHaveCount(0);
    expect(await check('completed','Completed')).toEqual(header);
    await button('Review partial invoice').click();
    await expect(page.locator('main')).toHaveAttribute('data-reviewed','yes');
    await closeout.click();
    await button('Labor and materials').click();
    const materials = page.getByLabel('Materials ($)',{exact:true});
    await materials.fill('74');
    await button('Back to costs').click();
    await button('Review recorded expenses').click();
    await button('Close expenses').click();
    await button('Labor and materials').click();
    await expect(materials).toHaveValue('74');
    await capture('expanded');
  });
});

for (const width of [390,1280]) test('Review, add one expense, cancel and confirm without collecting or invoicing at '+width, async ({page,baseURL},info)=>{
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL), 'Local Vite only');
  await page.setViewportSize({width,height:width===390?844:960});
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin?route.continue():route.abort());
  await page.goto('/');
  const enabled=await page.evaluate(async()=>{
    const load=new Function('path','return import(path)');
    const {default:React}=await load('/node_modules/.vite/deps/react.js');
    const {default:dom}=await load('/node_modules/.vite/deps/react-dom_client.js');
    const {JobWorkspace}=await load('/src/features/work/JobWorkspace.tsx');
    const {saveServiceCompletion}=await load('/src/features/work/contractorJobWorkflow.ts');
    const {createPrivateExpenseRenderer,jobCloseoutPreviewEnabled}=await load('/src/features/expenses/mountPrivateExpenses.tsx');
    const backend='http://127.0.0.1:54321';
    if (!jobCloseoutPreviewEnabled(backend)) return false;
    const el=React.createElement, node=document.createElement('main');
    node.style.cssText='max-width:1024px;margin:auto;padding:16px';
    document.body.replaceChildren(node);
    const root=dom.createRoot(node), company=crypto.randomUUID(), jobId=crypto.randomUUID();
    const job={id:jobId,contractor_id:company,name:'Kitchen repair',local_contact_id:'sample',updated_at:'2026-12-01',
      status:'draft',job_status:'in_progress',job_type:'service_visit',rooms_with_findings:[],report_storage_path:null};
    const invoice=Object.freeze({id:'sample-invoice',job_id:jobId,contractor_id:company,invoice_type:'progress',invoice_number:'F-02',
      status:'partially_paid',subtotal_cents:250000,discount_cents:0,total_cents:250000,tax_cents:0,amount_paid_cents:100000,
      line_items:[{id:'line',unit_price_cents:250000,quantity:1,line_title:'Repair'}]});
    const calls:string[]=[];
    let recorded=false, fail=true;
    const filters:Record<string,unknown>={};
    const query={
      update:(values:Record<string,unknown>)=>{
        if (Object.keys(values).sort().join(',')!=='completed_at,job_status,updated_at' || values.job_status!=='completed') throw Error('Unexpected write');
        calls.push('complete'); return query;
      },
      eq:(key:string,value:unknown)=>{filters[key]=value;return query;},
      is:(key:string,value:unknown)=>{filters[key]=value;return query;},select:()=>query,
      single:async()=>{
        if (filters.id!==jobId || filters.contractor_id!==company || filters.updated_at!==job.updated_at || filters.job_status!==job.job_status ||
            filters.status!=='draft' || filters.report_storage_path!==null) throw Error('Missing job guard');
        return {data:{...job,job_status:'completed'}};
      },
    };
    const client={
      from:(table:string)=>{ if(table!=='inspections') throw Error(table); return query; },
      rpc:async(name:string,args:Record<string,unknown>)=>{
        if (name==='servsync_complete_visit_event_for_job' && args.p_inspection_id===jobId) {calls.push('visit');return {};}
        if(args.p_kind!=='job'||args.p_id!==jobId) throw Error('Unexpected scope');
        if(name==='servsync_job_expense_view') return {data:{kind:'manage',entries:[],costs_cents:recorded?51234:48000}};
        if(name==='servsync_job_expense_submit' && args.p_amount_cents===3234){
          if (fail) {
            fail=false; node.dataset.attempt=String(args.p_request_id);
            recorded=true;calls.push('expense');throw Error('Lost response');
          }
          if(args.p_request_id!==node.dataset.attempt) throw Error('Unexpected retry');
          return {};
        }
        throw Error('Unexpected RPC');
      },
    };
    let role='owner';
    let location={owner:company,selected:'',filter:'all',search:''};
    const navigate=(next:typeof location)=>{location=next;render();};
    function render(){
      node.dataset.calls=calls.join(',');
      node.dataset.invoice=[invoice.status,invoice.amount_paid_cents].join(':');
      Object.assign(window,{switchFixtureRole:()=>{role=role==='owner'?'office':'owner';render();}});
      root.render(el(React.Fragment,null,
        el(JobWorkspace,{client,location,navigate,contractor:{id:company,business_name:'Harbor Home Services'},tools:{},
          capabilities:{},manager:true,billing:true,jobs:[job],estimates:[],invoices:[invoice],items:{},connections:[],
          locals:[{id:'sample',contractor_id:company,display_name:'Taylor Sample'}],
          renderExpenses:createPrivateExpenseRenderer(client,company,role,role,backend),
          closeJob:async(selected:typeof job)=>{
            Object.assign(job,await saveServiceCompletion(client,selected,'2026-12-12',{company}));
            render();
          }})));
    }
    render();return true;
  });
  test.skip(!enabled,'Requires both local preview flags');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const review=page.getByRole('dialog',{name:'Review job before closing'});
  const main=page.locator('main');
  await page.getByRole('button',{name:/Kitchen repair/}).click();
  await expect(page.getByRole('button',{name:/Job costs & profit/})).toContainText('$480.00');
  await button('Close job').click();
  await expect(review).toContainText('Payment outstanding');
  await expect(review).toContainText('$520.00');
  await review.getByRole('button',{name:'Add expense'}).click();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await page.getByLabel('Amount ($)').fill('32.34');
  await button('Record expense').click();
  await expect(page.getByRole('alert').filter({hasText:'not confirmed'})).toBeVisible();
  await button('Retry same expense').click();
  await expect(review).toContainText('Expense saved');
  await expect(review).toContainText('$512.34');
  await expect(review).toContainText('$487.66');
  await expect(review).toContainText('Invoiced less recorded costs$1,987.66');
  await expect(review).toContainText('Collections less recorded costs$487.66');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('review.png')});
  await button('Cancel').click();
  await expect(button('Close job')).toBeFocused();
  await expect(page.getByTestId('job-document-banner')).toContainText('In Progress');
  await page.evaluate(()=>(window as unknown as {switchFixtureRole:()=>void}).switchFixtureRole());
  await expect(page.getByRole('button',{name:/Job costs & profit/})).toHaveCount(0);
  await button('Close job').click();
  await expect(review).not.toContainText('$');
  await expect(review.getByRole('button',{name:'Add expense'})).toHaveCount(0);
  await button('Cancel').click();
  await page.evaluate(()=>(window as unknown as {switchFixtureRole:()=>void}).switchFixtureRole());
  await expect(page.getByRole('button',{name:/Job costs & profit/})).toContainText('$512.34');
  await button('Close job').click();
  await expect(review).toContainText('$487.66');
  await button('Confirm close').click();
  await expect(main).toHaveAttribute('data-calls','expense,complete,visit');
  await expect(main).toHaveAttribute('data-invoice','partially_paid:100000');
  await button('Back to Work').click();
  await page.getByRole('button',{name:/Kitchen repair/}).click();
  await expect(page.getByTestId('job-document-banner')).toContainText('Completed');
  await expect(page.getByRole('button',{name:/Job costs & profit/})).toContainText('$512.34');
  await expect(button('Close job')).toHaveCount(0);
});

test('direct-invoice closure uses only the verified planning link and its revision',async({page,baseURL})=>{
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL),'Local Vite only');
  await page.setViewportSize({width:390,height:844});
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin?route.continue():route.abort());
  await page.goto('/');
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)');
    const {default:React}=await load('/node_modules/.vite/deps/react.js');
    const {default:dom}=await load('/node_modules/.vite/deps/react-dom_client.js');
    const {JobWorkspace}=await load('/src/features/work/JobWorkspace.tsx');
    const {createPrivateExpenseRenderer}=await load('/src/features/expenses/mountPrivateExpenses.tsx');
    const company=crypto.randomUUID(), plan=crypto.randomUUID(), invoice=crypto.randomUUID();
    const main=document.createElement('main');
    document.body.replaceChildren(main);
    const root=dom.createRoot(main),el=React.createElement;
    const date='2026-12-15T12:30:00Z';
    const link={id:plan,contractor_id:company,subject_type:'local_contact',subject_display_name_snapshot:'Taylor',
      property_display_snapshot:'Rental',title:'Invoice job',status:'consumed',work_format:'standard',
      legacy_inspection_id:null,intended_output:'invoice',launched_output_type:'invoice',
      launched_job_id:null,launched_job_id_snapshot:null,launched_estimate_id:null,launched_estimate_id_snapshot:null,
      launched_invoice_id:invoice,launched_invoice_id_snapshot:invoice,created_at:date,updated_at:date,launched_at:date};
    const query={select:()=>query,order:()=>query,in:()=>query,data:[link]};
    const state={draft:plan,invoice,revision:null as string|null,closed:false};
    let changes=0;
    const client={from:(table:string)=>{if(table!=='contractor_work_drafts') throw Error(table);return query;},
      rpc:async(name:string,args:Record<string,unknown>)=>{
        if(name==='servsync_job_expense_view' && args.p_id===plan && args.p_kind==='draft')
          return {data:{kind:'manage',entries:[],costs_cents:1234}};
        if(name!=='servsync_direct_job_states'||args.p_contractor_id!==company) throw Error(name);
        if(args.p_action){
          if(args.p_draft_id!==plan||args.p_invoice_id!==invoice||args.p_revision!==state.revision) throw Error('Stale job');
          if(changes++===0) return {error:{code:'PT409'}};
          state.closed=args.p_action==='close';
          state.revision=String(changes);
          main.dataset.changed=String(changes);
        }
        return {data:{can_change:true,jobs:[{...state}]}};
      }};
    const doc=Object.freeze({id:invoice,contractor_id:company,title:'Invoice job',invoice_number:'F-03',invoice_type:'total',
      status:'sent',total_cents:12000,subtotal_cents:12000,discount_cents:0,tax_cents:0,amount_paid_cents:0,
      line_items:[{id:'line',line_title:'Fixture repair',quantity:1,unit_price_cents:12000}]});
    root.render(el(JobWorkspace,{location:{owner:company,selected:'draft:'+plan,filter:'all',search:''},navigate:()=>{},
      client,manager:true,billing:true,contractor:{id:company,business_name:'Sample'},capabilities:{contractorId:company,canReadDrafts:true},
      tools:{},jobs:[],invoices:[doc],estimates:[],items:{},connections:[],locals:[],
      renderExpenses:createPrivateExpenseRenderer(client,company,'fixture','owner','http://127.0.0.1:54321')}));
  });
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  for(let attempt=0;attempt<2;attempt++) {
    await button('Close job').click();
    await expect(page.getByRole('dialog')).toContainText('Payment outstanding');
    await expect(page.getByRole('dialog')).toContainText('-$12.34');
    await button('Confirm close').click();
    if (attempt===0) {
      await expect(page.getByText('Job status unavailable.')).toBeVisible();
      await button('Refresh status').click();
    }
  }
  await expect(page.getByText('Job closed',{exact:true})).toBeVisible();
  await expect(page.locator('main')).toHaveAttribute('data-changed','2');
  page.once('dialog',dialog=>dialog.accept());
  await button('Reopen job').click();
  await expect(page.getByText('Job open',{exact:true})).toBeVisible();
  await expect(button('Close job')).toBeVisible();
  await expect(page.locator('main')).toHaveAttribute('data-changed','3');
});
