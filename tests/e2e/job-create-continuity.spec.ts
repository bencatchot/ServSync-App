import { test, expect, type Page } from '@playwright/test';

test.use({ browserName:'webkit' });

for (const mobile of [false,true]) test.describe(mobile ? 'phone' : 'desktop', () => {
  test.use(mobile ? { isMobile:true, hasTouch:true, viewport:{width:390,height:844} }
    : { viewport:{width:1280,height:960} });
  test.beforeEach(async ({page,baseURL,browserName}) => {
    expect(browserName).toBe('webkit');
    test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL),'Local Vite only');
    await page.route('**/*',route=>new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort());
    await page.goto('/');
    await page.evaluate(async()=>{
      const load = new Function('path','return import(path)');
      const {default:React} = await load('/node_modules/.vite/deps/react.js');
      const {default:dom} = await load('/node_modules/.vite/deps/react-dom_client.js');
      const {JobWorkspace} = await load('/src/features/work/JobWorkspace.tsx');
      const {DurableDraftWorkspace,JobEditorFrame} = await load('/src/features/drafts/DurableDraftWorkspace.tsx');
      const {createBlankSharedDraftComposerDraft} = await load('/src/features/drafts/draftComposerMappings.ts');
      const {createPlanningExpenseRenderer} = await load('/src/features/expenses/mountPrivateExpenses.tsx');
      const el = React.createElement;
      const node = document.createElement('main');
      node.style.cssText='max-width:1100px;margin:auto;padding:16px';
      document.body.replaceChildren(node);
      const root = dom.createRoot(node);
      const company=crypto.randomUUID(), plan=crypto.randomUUID(), customer=crypto.randomUUID();
      const contractor={id:company,business_name:'Harbor Home Services'};
      const capabilities={contractorId:company,canReadDrafts:true,canPersistDraft:true,canLaunchEstimate:true,
        canLaunchInvoice:true,canLaunchJob:true};
      const customers=[{key:'local:'+customer,subjectType:'local',customerId:customer,label:'Taylor Sample',
        statusLabel:'Local',properties:[{id:crypto.randomUUID(),label:'Main'},{id:crypto.randomUUID(),label:'Rental'}]}];
      const fixture={fail:'', committed:0, release:()=>{}};
      Object.assign(window,{jobFixture:fixture});
      let costs:Record<string,unknown>|undefined;
      let items:Record<string,unknown>[]=[];
      let saved:Record<string,unknown>|undefined;
      const calls:string[]=[];
      Object.assign(window,{jobTestCalls:calls});
      const client={
        from:(table:string)=>{
          if (table!=='contractor_work_drafts') throw Error('Unexpected table');
          const q={select:()=>q,in:()=>q,order:()=>q,data:saved?[saved]:[]};
          return q;
        },
        rpc:async(name:string,args:Record<string,unknown>)=>{
          calls.push(name);
          if (name==='servsync_owner_job_plan' && args.p_id===plan && args.p_kind==='draft'){
            if (args.p_action==='read') return {data:costs ?? {kind:'empty'}};
            if (args.p_action==='save' && args.p_revision===0 && !costs) {
              costs={kind:'plan',revision:1,materials_cents:args.p_materials_cents,
                labor_hours_hundredths:args.p_labor_hours_hundredths,labor_rate_cents:args.p_labor_rate_cents};
              return {data:costs};
            }
          }
          if (name==='servsync_job_expense_view' && args.p_id===plan && args.p_kind==='draft')
            return {data:{kind:'manage',entries:[],costs_cents:0}};
          if (name==='servsync_save_work_draft' && !saved && args.p_draft_id===null) {
            if (fixture.fail==='deny') {
              fixture.fail='';
              return {error:{message:'DRAFT_INVALID'}};
            }
            if (fixture.fail==='wait') await new Promise<void>(resolve=>{fixture.release=resolve;});
            const metadata=args.p_metadata as Record<string,unknown>;
            if(metadata.local_contact_id!==customer || metadata.local_home_id!==customers[0].properties[1].id)
              throw Error('The selected customer and rental must match');
            saved={...metadata,subject_type:'local_contact',id:plan,contractor_id:company,created_by_user_id:null,status:'active',
              subject_display_name_snapshot:'Taylor Sample',property_display_snapshot:'Rental',
              legacy_inspection_id:null,launched_output_type:null,launched_estimate_id:null,launched_job_id:null,
              launched_invoice_id:null,launched_estimate_id_snapshot:null,launched_job_id_snapshot:null,
              launched_invoice_id_snapshot:null,launched_at:null,launched_by_user_id:null,
              created_at:'2026-12-17T00:00:00Z',updated_at:'2026-12-17T00:00:00Z'};
            items=(args.p_items as Record<string,unknown>[]).map((item,sort_order)=>({
              ...item,sort_order,id:crypto.randomUUID(),draft_id:plan,contractor_id:company,room_id:null,room_label:null,location_label:null,
              created_at:'2026-12-17T00:00:00Z',updated_at:'2026-12-17T00:00:00Z',
            }));
            fixture.committed++;
            if(fixture.fail==='lost') throw Error('No response');
          } else if (name!=='servsync_get_work_draft' || args.p_draft_id!==plan) throw Error('Unexpected RPC');
          return {data:{draft:saved,items,launches:[]}};
        },
      };
      let target:Record<string,unknown>|null=null;
      let location={owner:company,selected:'',filter:'all',search:''};
      const onOpenTarget=(next:typeof target)=>{ target=next; render(); };
      function render() {
        if (!target) return root.render(el(JobWorkspace,{contractor,client,location,capabilities,manager:true,
          billing:true,tools:{},jobs:[],estimates:[],invoices:[],items:{},locals:[],connections:[],
          start:()=>onOpenTarget({kind:'new',initialDraft:createBlankSharedDraftComposerDraft()}),
          navigate:(next:typeof location)=>{ location=next; render(); },resume:onOpenTarget}));
        root.render(el(JobEditorFrame,{workspace:true,target,title:'New Job'},
          el(DurableDraftWorkspace,{client,mode:'editor',target,capabilities,legacyDrafts:[],customerOptions:customers,
            launchEnabled:true,previewBusinessName:contractor.business_name,canCreateCustomer:true,
            renderCustomerCreation:()=>null,canViewPriceBook:true,priceBookItems:[],priceBookLoadState:'ready',
            savedWorkTemplates:[],checklistOptions:[],onOpenTarget,onBack:()=>{location.selected='';onOpenTarget(null);},
            onJobCreated:({draft}:{draft:{draftId:string}})=>onOpenTarget({kind:'durable',draftId:draft.draftId}),
            documentTools:{billing:true,estimateSend:true,invoiceSend:true,connections:[],locals:[{
              contractor_id:company,id:customer,homes:[{id:customers[0].properties[1].id,local_contact_id:customer}],
            }],renderSchedule:()=>null},
            renderPlanningExpenses:createPlanningExpenseRenderer({enabled:true},client,company,'fictional','owner','http://127.0.0.1:54321'),
          })));
      }
      render();
    });
  });

  const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
  const calls=(page:Page)=>page.evaluate(()=>(window as unknown as {jobTestCalls:string[]}).jobTestCalls);
  const commits=(page:Page)=>page.evaluate(()=>(window as unknown as {jobFixture:{committed:number}}).jobFixture.committed);
  const open=async (page:Page)=>{
    if(mobile) await button(page,'New Job').tap();
    else await button(page,'New Job').click();
    await expect(button(page,'Create job')).toHaveCount(0);
    await expect(button(page,'Price Book')).toBeVisible();
    await expect(button(page,'Add expense')).toHaveCount(0);
    await expect(button(page,'Send as invoice')).toBeDisabled();
  };
  const select=async (page:Page)=>{
    await page.getByTestId('durable-draft-customer').fill('Taylor');
    const result=page.getByRole('option',{name:/Taylor/});
    if(mobile) await result.tap();
    else await result.click();
    await page.getByTestId('durable-draft-property').selectOption({label:'Rental'});
  };
  const anchors=(page:Page)=>page.evaluate(()=>{
    const box=(selector:string)=>{
      const {x,y,width}=document.querySelector(selector)!.getBoundingClientRect();
      return [x+scrollX,y+scrollY,width];
    };
    return {scroll:[scrollX,scrollY], bar:box('[data-testid=draft-action-bar]'), banner:box('[data-testid=job-document-banner]'),
      preview:box('[data-testid=draft-action-bar] button:last-child'), customer:box('[data-testid=durable-draft-customer]'),
      property:box('[data-testid=durable-draft-property]'), title:box('input[aria-label="Job title"]'),
      scope:box('textarea[aria-label="Scope of work"]'), lines:box('[data-testid=durable-draft-work-items]')};
  });
  test('New Job opens pricing directly, saves one job inline and reopens from Work', async ({page},info)=>{
    const customer=page.getByTestId('durable-draft-customer');
    const title=page.getByLabel('Job title',{exact:true});
    const scope=page.getByLabel('Scope of work',{exact:true});
    await open(page);
    await page.screenshot({path:info.outputPath('new.png')});
    await page.waitForTimeout(1050);
    await button(page,'Save').click();
    await expect(customer).toBeFocused();
    await button(page,'Back to Work').click();
    await open(page);
    await select(page);
    await button(page,'Save').click();
    await expect(title).toBeFocused();
    expect(await calls(page)).toEqual([]);
    await title.fill('Faucet replacement');
    await scope.fill('Replace the kitchen faucet and test for leaks.');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await expect(page.getByTestId('job-document-banner')).toContainText('New job');
    const before=await anchors(page);
    await page.screenshot({path:info.outputPath('before.png')});
    await expect(page.getByTestId('job-document-banner')).toContainText('Saved');
    await expect(button(page,'Add expense')).toBeVisible();
    await expect(button(page,'View job expenses')).toContainText('(0)');
    await expect(scope).toBeFocused();
    await page.screenshot({path:info.outputPath('after.png')});
    expect(await anchors(page)).toEqual(before);
    console.log('Stable anchors',JSON.stringify(before));
    expect(await calls(page)).not.toContain('servsync_get_work_draft');
    // Reproduce the saved planning record, before a single line or expense.
    const documents=page.getByRole('region',{name:'Customer documents'});
    const tools=page.getByTestId('durable-draft-work-items');
    await expect(page.getByLabel(/line item 1 description/i)).toHaveValue('');
    await expect(page.getByLabel(/line item 1 unit price/i)).toHaveValue('');
    await expect(button(page,'Close job')).toHaveCount(0);
    await page.screenshot({path:info.outputPath('saved-empty.png'),fullPage:true});
    await button(page,'Preview').click();
    await documents.scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('documents.png')});
    for(const name of ['Preview estimate','Send as estimate','Preview invoice','Send as invoice']) {
      const control=documents.getByRole('button',{name,exact:true});
      await expect(control).toBeVisible();
      await expect(control).toBeEnabled();
      await control.click({trial:true});
    }
    await expect(documents).toContainText('Enter a description and price on Line 1');
    if(mobile) await button(page,'Send as estimate').tap();
    else await button(page,'Send as estimate').click();
    await expect(page.getByLabel(/line item 1 description/i)).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(tools).toContainText('Line 1 — enter a description and a price');
    await expect(documents.getByRole('alert')).toContainText('Line 1');
    expect(await commits(page)).toBe(1);
    const costButton=page.getByRole('button',{name:/Job costs & profit/});
    const jobActions=page.getByRole('region',{name:'Job actions'});
    await expect(jobActions).toContainText('Plans can’t be closed directly.');
    await expect(jobActions.getByRole('button',{name:/Job costs & profit/})).toBeVisible();
    await expect(tools.getByRole('button',{name:'Add expense'})).toBeVisible();
    await expect(tools).not.toContainText('Job costs');
    await expect(tools).not.toContainText('Start field work');
    await expect(button(page,'Start field work')).toHaveCount(0);
    await costButton.click();
    const panel=page.getByRole('region',{name:'Job costs and profit'});
    await panel.getByLabel('Materials ($)').fill('15');
    await panel.getByLabel('Labor hours').fill('1.5');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await expect(panel).toContainText('Projected gross profitUnknown');
    await button(page,'Save estimated costs').click();
    await expect(panel).toContainText('Estimated costs saved privately.');
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Faucet replacement/}).click();
    await expect(title).toHaveValue('Faucet replacement');
    await expect(customer).toHaveValue('Taylor Sample');
    await expect(page.getByTestId('durable-draft-property').locator('option:checked')).toHaveText('Rental');
    await expect(scope).toHaveValue('Replace the kitchen faucet and test for leaks.');
    await expect(button(page,'Add expense')).toBeVisible();
    expect(await anchors(page)).toEqual(before);
    await page.getByLabel(/line item 1 description/i).fill('Install faucet');
    await page.getByLabel(/line item 1 unit price/i).fill('120');
    await costButton.click();
    await expect(panel.getByLabel('Labor hours')).toHaveValue('1.50');
    await expect(panel).toContainText('Projected gross profit$60.00');
    await page.screenshot({path:info.outputPath('projected.png'),fullPage:true});
    await costButton.click();
    await expect(button(page,'Start field work')).toBeHidden();
    await jobActions.getByText('Field work · Optional').click();
    await button(page,'Start field work').click();
    const start = page.getByRole('dialog',{name:'Start field work?'});
    await expect(start).toContainText('No invoice is created or sent.');
    await start.getByRole('button',{name:'Cancel'}).click();
    for(const kind of ['estimate','invoice']) {
      await button(page,'Send as '+kind).click();
      const review=page.getByRole('dialog',{name:'Review '+kind});
      await expect(review).toContainText('$120.00');
      await review.getByRole('button',{name:'Cancel',exact:true}).click();
      await expect(review).toHaveCount(0);
    }
    expect((await calls(page)).filter(name=>name==='servsync_save_work_draft')).toHaveLength(1);
    expect(await commits(page)).toBe(1);
    expect((await calls(page)).every(name=>['servsync_get_work_draft','servsync_save_work_draft','servsync_job_expense_view','servsync_owner_job_plan'].includes(name))).toBe(true);
  });
  test('Pricing can be entered before the first save and remains on the same job',async ({page})=>{
    await open(page);
    await select(page);
    const description=page.getByLabel(/line item 1 description/i);
    await description.fill('Inspection');
    await page.getByLabel(/line item 1 unit price/i).fill('120');
    await page.getByLabel('Job title',{exact:true}).fill('Faucet replacement');
    await expect(button(page,'Add expense')).toBeVisible();
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Faucet replacement/}).click();
    await expect(description).toHaveValue('Inspection');
    await expect(page.getByLabel(/line item 1 unit price/i)).toHaveValue(/^120(\.00)?$/);
    expect(await commits(page)).toBe(1);
  });
  for(const failure of ['deny','lost','wait']) test('Initial save handles '+failure+' without losing input or duplicating work', async ({page})=>{
    await open(page);
    await page.evaluate(mode=>{(window as unknown as {jobFixture:{fail:string}}).jobFixture.fail=mode;},failure);
    await select(page);
    await button(page,'Repair').click();
    const scope=page.getByLabel('Scope of work',{exact:true});
    if (failure==='wait') {
      await expect(page.getByTestId('job-document-banner')).toContainText('Saving');
      await scope.fill('Still typing.');
      await page.evaluate(()=>(window as unknown as {jobFixture:{release:()=>void}}).jobFixture.release());
      await expect(button(page,'Add expense')).toBeVisible();
      await expect(scope).toHaveValue('Still typing.');
      await expect(scope).toBeFocused();
      await expect(page.getByTestId('job-document-banner')).toContainText('Unsaved changes');
      page.once('dialog',dialog=>dialog.dismiss());
      await button(page,'Back to Work').click();
      await expect(scope).toHaveValue('Still typing.');
    } else if (failure==='deny') {
      await expect(page.getByRole('alert')).toContainText('try Save again');
      expect(await commits(page)).toBe(0);
      await button(page,'Save').click();
      await expect(button(page,'Add expense')).toBeVisible();
    } else {
      await expect(page.getByRole('alert')).toContainText('Save unconfirmed');
      await scope.fill('Still here');
      await expect(button(page,'Save')).toBeDisabled();
      await expect(button(page,'Send as estimate')).toBeDisabled();
      await page.waitForTimeout(1200);
      await expect(scope).toHaveValue('Still here');
      page.once('dialog',dialog=>dialog.accept());
      await button(page,'Back to Work').click();
      await page.getByRole('button',{name:/Repair/}).click();
      await expect(button(page,'Add expense')).toBeVisible();
    }
    expect(await commits(page)).toBe(1);
    expect((await calls(page)).filter(name=>name==='servsync_save_work_draft')).toHaveLength(failure==='deny'?2:1);
  });
});
