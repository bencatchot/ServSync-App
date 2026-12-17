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
          local_contact_id:'sample',job_status:phase,status:'draft',job_type:'service',rooms_with_findings:[]};
        const line = {id:'work',inspection_id:jobId,contractor_id:company,title:'Install faucet',quantity:1,
          unit_price_cents:12000,billable:true,billing_status:'unbilled',completion_status:phase==='completed'?'completed':'open',
          internal_notes:'INTERNAL FIXTURE NOTE'};
        root.render(el(JobWorkspace,{location,navigate,client,contractor,tools:{},manager:true,billing:true,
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
    const closeout = page.locator('summary').filter({hasText:'Job closeout'});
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
      await expect(page.getByLabel('Estimated materials ($)',{exact:true})).toBeHidden();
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
    const header = await check('planning','Unsent');
    await button('Add expense').click();
    await expect(page.getByRole('dialog').getByLabel(/Amount/)).toBeVisible();
    await button('Close expenses').click();
    await expect(page.getByLabel(/line item 1 description/i)).toHaveValue('Install faucet');
    await closeout.click();
    await expect(page.getByRole('region',{name:'Job closeout preview'}).getByText('Recorded direct costs',{exact:true})).toBeVisible();
    await closeout.click();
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
    await status('completed');
    expect(await check('completed','Completed')).toEqual(header);
    await button('Review partial invoice').click();
    await expect(page.locator('main')).toHaveAttribute('data-reviewed','yes');
    await closeout.click();
    const materials = page.getByLabel('Estimated materials ($)',{exact:true});
    await materials.fill('74');
    await button('View job expenses').click();
    await button('Close expenses').click();
    await expect(materials).toHaveValue('74');
    await capture('expanded');
  });
});
