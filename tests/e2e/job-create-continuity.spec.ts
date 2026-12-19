import { test, expect, type Page } from '@playwright/test';
import {jobView,tiles,type Point} from '../../src/features/expenses/routeView';
import { mileageHandler } from '../../api/planned-mileage';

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
      const {JobSurface} = await load('/src/features/work/JobDocument.tsx');
      const {JobWorkspace,JobEditorHeader} = await load('/src/features/work/JobWorkspace.tsx');
      const {DurableDraftWorkspace,JobEditorFrame} = await load('/src/features/drafts/DurableDraftWorkspace.tsx');
      const {createBlankSharedDraftComposerDraft} = await load('/src/features/drafts/draftComposerMappings.ts');
      const {createPlanningExpenseRenderer,createPrivateExpenseRenderer} = await load('/src/features/expenses/mountPrivateExpenses.tsx');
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
      const fixture={travelOnly:false,travelEnabled:false,expense:0,fail:'', committed:0, release:()=>{}};
      Object.assign(window,{jobFixture:fixture,routeFixture:{company,plan,customer,rental:customers[0].properties[1].id}});
      let revision=crypto.randomUUID(), closed=false;
      let prefs:{revision:number;base:unknown;rateMills:unknown}={revision:0,base:null,rateMills:null};
      let costs:Record<string,unknown>|undefined;
      let items:Record<string,unknown>[]=[];
      let saved:Record<string,unknown>|undefined;
      const calls:string[]=[];
      Object.assign(window,{jobTestCalls:calls});
      const client={
        auth:{getSession:async()=>({data:{session:{access_token:'fictional-test-only'}}})},
        from:(table:string)=>{
          if (table!=='contractor_work_drafts') throw Error('Unexpected table');
          const q={select:()=>q,in:()=>q,order:()=>q,data:saved?[saved]:[]};
          return q;
        },
        rpc:async(name:string,args:Record<string,unknown>)=>{
          calls.push(name);
          if (name==='servsync_direct_job_states') {
            if(args.p_action){
              if(args.p_draft_id!==plan || args.p_revision!==revision || args.p_contractor_id!==company ||
                args.p_action!==(closed?'reopen_plan':'close_plan')) throw Error('Unexpected transition');
              revision=crypto.randomUUID();
              closed=!closed;
            }
            return {data:{jobs:[],can_change:true,plans:saved?.status==='active'?[{
              draft:plan,job:null,closed,revision,updated:saved.updated_at,
            }]:[]}};
          }
          if (name==='servsync_list_local_customer_summaries')
            return {data:[{id:customer,display_name:'Taylor Sample',homes:customers[0].properties.map(item=>({
              id:item.id,nickname:item.label,address_line1:item.label==='Rental'?'18 Sample Lane':'1 Other Place',city:'Testville',state:'XY',zip_code:'00000',
            }))}]};
          if (name==='servsync_job_expense_view' && (args.p_id===quote || args.p_id===field)) return {data:{kind:'manage',entries:[],costs_cents:0}};
          if (name==='servsync_owner_travel_defaults' && args.p_id===plan && args.p_kind==='draft'){
            if(args.p_action!=='read'){
              if(args.p_revision!==prefs.revision)return {data:{kind:'conflict'}};
              prefs={revision:prefs.revision+1,base:args.p_base??null,rateMills:args.p_rate_mills??null};
            }
            return {data:{kind:'defaults',...prefs}};
          }
          if (name==='servsync_owner_job_plan' && args.p_id===plan && args.p_kind==='draft'){
            if (args.p_action==='read') return {data:costs ?? (fixture.travelEnabled?{kind:'empty',travel:null,travel_only_supported:fixture.travelOnly}:{kind:'empty'})};
            const action=String(args.p_action);
            const saving=fixture.travelEnabled?action.startsWith('save_mileage:'):action==='save';
            if (saving && args.p_revision===0 && !costs) {
              costs={kind:'plan',revision:1,travel_only_supported:fixture.travelOnly,...(fixture.travelEnabled && {travel:JSON.parse(action.slice(13))}),materials_cents:args.p_materials_cents,
                labor_hours_hundredths:args.p_labor_hours_hundredths,labor_rate_cents:args.p_labor_rate_cents};
              return {data:costs};
            }
          }
          if (name==='servsync_job_expense_view' && args.p_id===plan && args.p_kind==='draft')
            return fixture.fail==='ledger' ? {error:{message:'unavailable'}} : {data:{kind:'manage',entries:[],costs_cents:fixture.expense}};
          if (name==='servsync_job_expense_submit' && args.p_id===plan && args.p_kind==='draft' &&
            args.p_photo_base64===null && typeof args.p_amount_cents==='number'){
            fixture.expense+=args.p_amount_cents;
            return {};
          }
          if (name==='servsync_save_work_draft' && args.p_draft_id===(saved ? plan : null)) {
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
              ...item,sort_order,id:item.id ?? crypto.randomUUID(),draft_id:plan,contractor_id:company,room_id:null,room_label:null,location_label:null,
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
      // Model exact, persisted output links without sending a document or starting real work.
      const quote=crypto.randomUUID(), field=crypto.randomUUID(), bill=crypto.randomUUID();
      const ownerExpenses=createPrivateExpenseRenderer(client,company,'fictional','owner','http://127.0.0.1:54321');
      const output=(stage:string)=>{
        if(!saved || !fixture.committed) throw Error('Missing plan');
        const active=['active','invoiced','completed','resumed'].includes(stage);
        const billed=['invoiced','completed','resumed'].includes(stage);
        const common={contractor_id:company,local_contact_id:customer,local_home_id:customers[0].properties[1].id,
          title:'Faucet replacement',scope:'Replace the kitchen faucet and test for leaks.',updated_at:'2026-12-17T03:00:00Z'};
        const lines=[{id:'faucet',line_title:'Kitchen faucet',quantity:1,unit_price_cents:6800},
          {id:'supply',line_title:'Supply lines',quantity:2,unit_price_cents:600}]
          .map((line,sort_order)=>({...line,sort_order,line_type:'material',unit:'each'}));
        const price={...common,line_items:lines,subtotal_cents:20000,total_cents:20000,material_total_cents:8000,
          labor_mode:'job_total',job_labor_hours:1.5,labor_rate_cents:8000,labor_total_cents:12000,tax_cents:0};
        const estimate={...price,id:quote,status:active?'accepted':stage,inspection_id:active?field:null};
        const job={...common,id:field,name:common.title,summary:common.scope,estimate_id:quote,job_type:'service_visit',
          status:'draft',job_status:stage==='completed'?'completed':'in_progress',rooms_with_findings:[]};
        const invoice=Object.freeze({...price,id:bill,invoice_type:'total',estimate_id:quote,job_id:field,
          invoice_number:'F-01',status:'draft',amount_paid_cents:0,discount_cents:0});
        const work=lines.map(line=>({...line,inspection_id:field,contractor_id:company,title:line.line_title,
          completion_status:billed?'completed':'open',billable:true,billing_status:billed?'reserved':'unbilled',
          reserved_invoice_id:billed?bill:null,internal_notes:'NEVER-IN-DOCUMENT'}));
        saved={...saved,status:'consumed',launched_output_type:'estimate',intended_output:'estimate',
          launched_estimate_id:quote,launched_estimate_id_snapshot:quote,launched_at:common.updated_at};
        node.dataset.billing=billed?[invoice.status,invoice.amount_paid_cents].join(':'):'';
        const show=(editing=false)=>root.render(el(JobSurface,{editing,
          pane:el(JobWorkspace,{contractor,client,location:{...location,selected:'draft:'+plan},capabilities,manager:true,
            renderExpenses:ownerExpenses,editing,canCreateInvoice:true,billing:true,tools:{},jobs:active?[job]:[],
            estimates:[estimate],invoices:billed?[invoice]:[],items:{[field]:work},connections:[],
            locals:[{id:customer,contractor_id:company,display_name:'Taylor Sample'}],
            navigate:()=>{},openJob:()=>show(true),editEstimate:()=>show(true),
            closeJob:async(entity:{id:string})=>{if(entity.id!==field)throw Error('Wrong job');output('completed');},
            reopen:async(entity:{id:string})=>{if(entity.id!==field)throw Error('Wrong job');output('resumed');},
          })},editing && el(JobEditorHeader,{title:common.title,back:()=>show(false)})));
        show();
      };
      Object.assign(window,{showOutput:output});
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
    await expect(button(page,'Send as')).toBeDisabled();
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
      save:box('[data-testid=draft-action-bar] button:last-child'), customer:box('[data-testid=durable-draft-customer]'),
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
    await expect(button(page,'Close job')).toBeEnabled();
    await page.screenshot({path:info.outputPath('saved-empty.png'),fullPage:true});
    for(const menu of ['Preview','Send as']) {
      await button(page,menu).click();
      await page.screenshot({path:info.outputPath(menu+'.png')});
      for(const kind of ['estimate','invoice']) {
        const control=documents.getByRole('button',{name:menu+' '+kind,exact:true});
        await expect(control).toBeVisible();
        await expect(control).toBeEnabled();
        await control.click({trial:true});
      }
      if(menu==='Preview') await button(page,'Close Preview').click();
    }
    if(mobile) await button(page,'Send as estimate').tap();
    else await button(page,'Send as estimate').click();
    await expect(page.getByLabel(/line item 1 description/i)).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(tools).toContainText('Line 1 — enter a description and a price');
    await expect(documents.getByRole('alert')).toContainText('Line 1');
    expect(await commits(page)).toBe(1);
    const costButton=page.getByRole('button',{name:/Job costs & profit/});
    const jobActions=page.getByRole('region',{name:'Job actions'});
    await expect(jobActions).not.toContainText('unavailable while planning');
    await expect(jobActions.getByRole('button',{name:/Job costs & profit/})).toBeVisible();
    await expect(jobActions.getByRole('button',{name:'Add expense'})).toBeVisible();
    await expect(tools.getByRole('button',{name:'Add expense'})).toHaveCount(0);
    await expect(tools).not.toContainText('Job costs');
    await expect(tools).not.toContainText('Start field work');
    await expect(button(page,'Start field work')).toHaveCount(0);
    await costButton.click();
    const panel=page.getByRole('region',{name:'Job costs and profit'});
    await button(page,'Labor and materials').click();
    await panel.getByLabel('Materials ($)').fill('15');
    await panel.getByLabel('Labor hours').fill('1.5');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await expect(panel).toContainText('Projected profitUnknown');
    await button(page,'Save estimated costs').click();
    await expect(panel).toContainText('Estimated costs saved privately.');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Faucet replacement/}).click();
    await expect(page.getByTestId('job-contact')).toContainText('18 Sample Lane');
    await expect(page.getByTestId('job-contact')).not.toContainText('1 Other Place');
    await button(page,'Edit').click();
    await expect(title).toHaveValue('Faucet replacement');
    await expect(customer).toHaveValue('Taylor Sample');
    await expect(page.getByTestId('durable-draft-property').locator('option:checked')).toHaveText('Rental');
    await expect(scope).toHaveValue('Replace the kitchen faucet and test for leaks.');
    await expect(button(page,'Add expense')).toBeVisible();
    expect(await anchors(page)).toEqual(before);
    await page.getByLabel(/line item 1 description/i).fill('Install faucet');
    await page.getByLabel(/line item 1 unit price/i).fill('120');
    await costButton.click();
    await button(page,'Labor and materials').click();
    await expect(panel.getByLabel('Labor hours')).toHaveValue('1.50');
    await expect(panel).toContainText('Projected profit$60.00');
    await page.screenshot({path:info.outputPath('projected.png'),fullPage:true});
    await button(page,'Close job costs').click();
    await expect(button(page,'Start field work')).toBeHidden();
    await jobActions.getByText('More job tools').click();
    await expect(jobActions).not.toContainText('Start field work');
    await expect(button(page,'Close job')).toBeDisabled();
    for(const kind of ['estimate','invoice']) {
      await button(page,'Send as').click();
      await button(page,'Send as '+kind).click();
      const review=page.getByRole('dialog',{name:'Review '+kind});
      await expect(review).toContainText('$120.00');
      await review.getByRole('button',{name:'Cancel',exact:true}).click();
      await expect(review).toHaveCount(0);
    }
    expect((await calls(page)).filter(name=>name==='servsync_save_work_draft')).toHaveLength(1);
    expect(await commits(page)).toBe(1);
    expect((await calls(page)).every(name=>['servsync_direct_job_states','servsync_list_local_customer_summaries','servsync_get_work_draft','servsync_save_work_draft','servsync_job_expense_view','servsync_owner_job_plan'].includes(name))).toBe(true);
  });
  test('Working price less recorded expenses follows the saved job without a plan',async({page},info)=>{
    await open(page);
    await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Synthetic valve');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByLabel(/line item 1 description/i).fill('Valve replacement');
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    await button(page,'Save').click();
    const panel=page.getByRole('region',{name:'Job costs and profit'});
    const costs=page.getByRole('button',{name:/Job costs & profit/});
    const review=page.getByRole('dialog',{name:'Review job before closing'});
    await costs.click();
    await expect(panel).toContainText('No costs recorded yet');
    await expect(panel).toContainText('Working price less recorded costs$300.00');
    await expect(panel.getByLabel('Materials ($)')).toBeHidden();
    await panel.getByRole('button',{name:'Record another job expense'}).click();
    await page.getByRole('dialog').getByLabel('Amount ($)').fill('20');
    await button(page,'Record expense').click();
    await button(page,'Close expenses').click();
    await expect(panel).toContainText('Working price before tax$300.00');
    await expect(panel).toContainText('Recorded expenses$20.00');
    await expect(panel).toContainText('Working price less recorded costs$280.00');
    await expect(panel).toContainText('No invoice issued');
    await expect(panel).toContainText('Collections less recorded costs-$20.00');
    await panel.screenshot({path:info.outputPath('recorded.png')});
    const failLedger=(fail:string)=>page.evaluate(value=>{
      (window as unknown as {jobFixture:{fail:string}}).jobFixture.fail=value;
    },fail);
    await button(page,'Close job costs').click();
    await failLedger('ledger');
    await button(page,'Close job').click();
    await expect(review).toContainText('Costs unavailable');
    await expect(review).not.toContainText('$');
    await failLedger('');
    await review.getByRole('button',{name:'Retry',exact:true}).click();
    await expect(review).toContainText('Working price less recorded costs$280.00');
    await review.getByRole('button',{name:'Add expense'}).click();
    await page.getByRole('dialog').getByLabel('Amount ($)').fill('5');
    await button(page,'Record expense').click();
    await expect(review).toContainText('Working price less recorded costs$275.00');
    await button(page,'Cancel').click();
    await costs.click();
    await expect(panel).toContainText('Working price less recorded costs$275.00');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Synthetic valve/}).click();
    await costs.click();
    await expect(panel).toContainText('Working price less recorded costs$275.00');
    await button(page,'Labor and materials').click();
    await panel.getByLabel('Materials ($)').fill('40');
    await panel.getByLabel('Labor hours').fill('1');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await button(page,'Save estimated costs').click();
    await expect(panel).toContainText('Estimated costs saved privately');
    await expect(panel).toContainText('Projected profit$230.00');
    await expect(panel).toContainText('Working price less recorded costs$275.00');
    expect((await calls(page)).filter(name=>name==='servsync_job_expense_submit')).toHaveLength(2);
  });

  test('Costs dialog preserves the working page and unsaved inputs through Escape',async({page},info)=>{
    await open(page);
    await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Fictional fixture');
    await expect(button(page,'Add expense')).toBeVisible();
    const scope=page.getByLabel('Scope of work',{exact:true});
    await scope.fill('Unfinished edit.');
    const trigger=page.getByRole('button',{name:/^Job costs & profit/});
    const size=()=>page.evaluate(()=>[location.href,scrollY,document.documentElement.scrollHeight]);
    await trigger.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const initial=await size();
    await trigger.click();
    const dialog=page.getByRole('dialog',{name:'Job costs & profit'});
    await expect(dialog).toBeVisible();
    const route=button(page,'Mileage');
    await expect(route).toBeInViewport({ratio:1});
    await expect(button(page,'Enter miles')).toBeInViewport({ratio:1});
    await expect(button(page,'Labor and materials')).toBeInViewport({ratio:1});
    await expect(button(page,'Review recorded expenses')).toBeInViewport({ratio:1});
    expect(await dialog.evaluate(d=>d.scrollTop)).toBe(0);
    await dialog.screenshot({path:info.outputPath('cost-home.png')});
    await route.focus();
    await page.keyboard.press('Enter');
    const back=button(page,'Back to costs');
    await expect(back).toBeFocused();
    await expect(dialog.getByLabel('Starting address',{exact:true})).toBeInViewport({ratio:1});
    await expect(button(page,'Preview suppliers in Mapbox')).toHaveAccessibleDescription(/Mapbox receives the jobsite and map area/);
    await dialog.screenshot({path:info.outputPath('cost-route.png')});
    await back.press('Enter');
    await expect(route).toBeFocused();
    await route.click();
    await dialog.getByLabel('Starting address',{exact:true}).fill('22 Fictional Base');
    await back.click();
    await route.click();
    await expect(dialog.getByLabel('Starting address',{exact:true})).toHaveValue('22 Fictional Base');
    await back.click();
    await button(page,'Labor and materials').click();
    await dialog.getByLabel('Materials ($)').fill('45');
    await expect(dialog.getByText(/Kept until/)).toBeVisible();
    expect(await size()).toEqual(initial);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(scope).toHaveValue('Unfinished edit.');
    expect(await size()).toEqual(initial);
    await trigger.click();
    await expect(dialog.getByLabel('Materials ($)')).toHaveValue('45');
    await button(page,'Close job costs').click();
    await expect(trigger).toBeFocused();
  });

  test('Private defaults suggest one visit, never overwrite saved travel or calculate on edit',async({page})=>{
    let requests=0;
    await page.route('**/api/planned-mileage',r=>{requests++;return r.abort();});
    await page.evaluate(()=>{(window as unknown as {jobFixture:{travelEnabled:boolean}}).jobFixture.travelEnabled=true;});
    await open(page);
    await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Fictional fixture');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByLabel('Scope of work',{exact:true}).fill('Replace the fictional valve.');
    await page.getByLabel(/line item 1 description/i).fill('Fictional service');
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    await button(page,'Save').click();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    const panel=page.getByRole('region',{name:'Job costs and profit'});
    await button(page,'Labor and materials').click();
    await panel.getByLabel('Materials ($)').fill('40');
    await panel.getByLabel('Labor hours').fill('1');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await button(page,'Back to costs').click();
    await button(page,'Enter miles').click();
    await button(page,'Set mileage defaults').click();
    await panel.getByLabel('Default starting address').fill('22 Fictional Base');
    await panel.getByLabel('Default cost per mile ($)').fill('0');
    await button(page,'Save defaults').click();
    const rate=panel.getByLabel('Cost per mile ($)',{exact:true});
    await expect(rate).toHaveValue('0');
    await expect(panel.getByLabel('Visits',{exact:true})).toHaveValue('1');
    await expect(button(page,'Save estimated costs')).toBeEnabled();
    await panel.getByText('Map & driving directions').click();
    await expect(panel.getByLabel('Private base address')).toHaveValue('22 Fictional Base');
    await expect(panel).toContainText('18 Sample Lane');
    await rate.fill('0.5');
    await panel.getByLabel('Miles per visit',{exact:true}).fill('30');
    await button(page,'Save estimated costs').click();
    await expect(panel).toContainText('Estimated costs saved privately');
    await button(page,'Edit mileage defaults').click();
    await panel.getByLabel('Default starting address').fill('55 Other Base');
    await panel.getByLabel('Default cost per mile ($)').fill('0.99');
    await button(page,'Save defaults').click();
    await expect(panel).toContainText('Private defaults saved');
    await expect(rate).toHaveValue('0.5');
    await expect(panel).toContainText('Projected profit$215.00');
    await button(page,'Edit mileage defaults').click();
    await button(page,'Clear defaults').click();
    await expect(panel).toContainText('Defaults cleared');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Fictional fixture/}).click();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await button(page,'Enter miles').click();
    await expect(rate).toHaveValue('0.5');
    await expect(panel).toContainText('Projected profit$215.00');
    await panel.getByText('Map & driving directions').click();
    await expect(panel.getByLabel('Private base address')).toHaveValue('');
    expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/Fictional Base|Other Base/);
    expect(requests).toBe(0);
  });

  test('Mapbox previews a tapped place and ordered supplier trip without writing the plan',async({page})=>{
    await page.evaluate(()=>{(window as unknown as {jobFixture:{travelEnabled:boolean}}).jobFixture.travelEnabled=true;});
    let configured=false,searches=0,permit=0,release=()=>{};
    const wait=new Promise<void>(done=>{release=done;});
    const paths:string[]=[];
    await page.route('**/api/planned-mileage',route=>{
      expect(Object.keys(route.request().postDataJSON()).sort()).toEqual(['customer','draft','fingerprint','op','property']);
      expect(route.request().postDataJSON().op).toBe('mapbox');
      permit++;
      return configured?route.fulfill({json:{token:'pk.fixture.only'}}):route.fulfill({status:503,json:{error:'unconfigured'}});
    });
    // Stand-in for the GL renderer, with the Standard featureset interaction contract.
    await page.route('**/node_modules/.vite/deps/mapbox-gl.js*',r=>r.fulfill({contentType:'application/javascript',body:`
      export default {supported:()=>true,NavigationControl:class{},LngLatBounds:class{extend(){}},
        Marker:class{constructor({element}){this.el=element} setLngLat(){return this}
          addTo(map){map.c.append(this.el);return this}remove(){this.el.remove()}},
        Map:class{
          constructor({container,style,center}){
            if(style!=='mapbox://styles/mapbox/standard'||String(center)!=='-87.86,30.51')throw Error();
            this.c=container
          }
          once(name,fn){if(name==='load')setTimeout(fn,0)}
          addInteraction(id,{target,handler}){
            if(target.featuresetId!=='poi'||target.importId!=='basemap')throw Error();
            const poi=document.createElement('button');
            poi.type='button';poi.textContent='Jubilee Ace';
            poi.onclick=()=>handler({feature:{properties:{name:poi.textContent},geometry:{type:'Point',coordinates:[-87.9,30.52]}}});
            this.c.append(poi)
          }
          on(){}addControl(){}resize(){}addLayer(){}addSource(){}jumpTo(){}fitBounds(){}
          getSource(){return {setData:x=>{this.c.dataset.line=String(x.geometry?.coordinates?.length??0)}}}
          remove(){this.c.replaceChildren()}
        }}
    `}));
    const job=[-87.86,30.51],base=[-87.91,30.5];
    await page.route('https://api.mapbox.com/**',async route=>{
      const {pathname,searchParams:q}=new URL(route.request().url());
      expect(q.get('access_token')).toBe('pk.fixture.only');
      if(pathname==='/search/geocode/v6/forward'){
        expect(q.get('permanent')).toBe('false');
        const site=q.get('q')!.startsWith('18 Sample Lane');
        if(!site)expect(q.get('q')).toBe('22 Fictional Base');
        return route.fulfill({json:{features:[{geometry:{type:'Point',coordinates:site?job:base},
          properties:{feature_type:'address',match_code:{confidence:'exact'}}}]}});
      }
      if(pathname==='/search/searchbox/v1/forward'){
        searches++;
        expect(q.get('limit')).toBe('6');
        expect(q.get('proximity')).toBe(job.join(','));
        expect(q.get('types')).toBe('poi');
        return route.fulfill({json:{features:['Ferguson','Home Depot'].map((name,i)=>({
          geometry:{type:'Point',coordinates:[-87.88,i?30.54:30.53]},properties:{name,feature_type:'poi'}}))}});
      }
      expect(pathname).toContain('/directions/v5/mapbox/driving/');
      const path=pathname.split('/').pop()!;
      paths.push(path);
      const count=paths.length;
      if(count===2)await wait;
      if(count===4)return route.fulfill({status:503,json:{}});
      const coords=path.split(';').map(p=>p.split(',').map(Number));
      await route.fulfill({json:{code:'Ok',routes:[{distance:(count===1?12:count===2?99:14)*1609.344,
        legs:coords.slice(1).map(()=>({})),geometry:{type:'LineString',coordinates:coords}}]}}).catch(()=>{});
    });
    await open(page);await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Private trip fixture');
    await page.getByLabel('Scope of work',{exact:true}).fill('Install the fictional fixture.');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByLabel(/line item 1 description/i).fill('Fictional installation');
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    await button(page,'Save').click();
    const panel=page.getByRole('dialog',{name:'Job costs & profit'});
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await button(page,'Enter miles').click();
    const miles=panel.getByLabel('Total miles for this job');
    await miles.fill('10');
    await panel.getByLabel('Cost per mile ($)').fill('.50');
    await panel.getByText('Map & driving directions').click();
    expect(permit).toBe(0);
    const launch=button(page,'Plan with Mapbox');
    const close=button(page,'Close map');
    await launch.click();
    await expect(panel).toContainText('Mapbox isn’t available');
    await expect(close).toBeFocused();
    await close.press('Enter');
    await expect(launch).toBeFocused();
    await expect(button(page,'Plan on map with Geoapify')).toBeVisible();
    configured=true;
    await launch.click();
    await expect(panel.getByLabel('Mapbox route preview')).toBeInViewport({ratio:1});
    const poi=button(page,'Jubilee Ace');
    if(mobile)await poi.tap();else await poi.click();
    await button(page,'Add stop').click();
    const calc=button(page,'Calculate route');
    await calc.click();
    await expect(panel).toContainText('12 driving miles');
    await expect(panel).toContainText('Estimated travel · $6.00');
    expect(paths[0]).toBe('-87.86,30.51;-87.9,30.52;-87.86,30.51');
    expect(searches).toBe(0);
    await button(page,'Nearby suppliers').click();
    await button(page,'A · Ferguson').click();
    await button(page,'Add stop').click();
    await expect(panel).not.toContainText('12 driving miles');
    await panel.getByLabel('Private base address').fill('22 Fictional Base');
    await calc.click();
    await expect.poll(()=>paths.length).toBe(2);
    await button(page,'Move stop 3 up').click();
    release();
    await expect(calc).toBeEnabled();
    await expect(panel).not.toContainText('99 driving miles');
    await calc.click();
    await expect(panel).toContainText('14 driving miles');
    expect(paths[2]).toBe('-87.91,30.5;-87.86,30.51;-87.88,30.53;-87.9,30.52;-87.91,30.5');
    await expect(panel.getByLabel('Mapbox route preview')).toHaveAttribute('data-line','5');
    await expect(panel).toContainText('Estimated travel · $7.00');
    await expect(button(page,'Apply route miles')).toHaveCount(0);
    await expect(miles).toHaveValue('10');
    expect(await panel.evaluate(x=>x.scrollWidth-x.clientWidth)).toBeLessThan(2);
    await button(page,'Remove stop 2').click();
    await calc.click();
    await expect(panel).toContainText('Couldn’t verify this drive');
    await expect(panel).not.toContainText('14 driving miles');
    configured=false;
    await calc.click();
    await expect(panel).toContainText('Mapbox isn’t available');
    await expect(poi).toHaveCount(0);
    await close.click();
    await expect(miles).toHaveValue('10');
    await expect(panel).not.toContainText(/Ferguson|Home Depot|Jubilee Ace/);
    expect(searches).toBe(1);
    await button(page,'Back to costs').click();
    await button(page,'Labor and materials').click();
    await panel.getByLabel('Materials ($)').fill('40');
    await panel.getByLabel('Labor hours').fill('1');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await button(page,'Save estimated costs').click();
    await expect(panel).toContainText('Estimated costs saved privately');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button').filter({hasText:'Private trip fixture'}).click();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await expect(panel).toContainText('Projected profit$225.00');
    await expect(panel).toContainText('Recorded expenses$0.00');
    await button(page,'Enter miles').click();
    await expect(miles).toHaveValue('10');
    await button(page,'Close job costs').click();
    for(const kind of ['estimate','invoice']){
      await button(page,'Preview').click();await button(page,'Preview '+kind).click();
      const frame=page.getByRole('dialog',{name:'PDF preview'}).locator('iframe');
      const pdf=await frame.evaluate(async(el:HTMLIFrameElement)=>new TextDecoder('latin1').decode(await (await fetch(el.src)).arrayBuffer()));
      const text=[...pdf.matchAll(/\((.*?)\)\s*Tj/g)].map(m=>m[1]).join(' ');
      expect(text).toContain('$300.00');
      expect(text).not.toMatch(/Fictional Base|Mapbox|Jubilee Ace|Ferguson|Home Depot|driving miles|87\.86|30\.51|profit|225\.00/i);
      await button(page,'Close PDF preview').click();
    }
    expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/Ferguson|Jubilee Ace|pk.fixture|22 Fictional Base/);
  });

  test('Jobsite suppliers add once, follow ordered stops, and cannot block manual pins',async({page},info)=>{
    await page.evaluate(()=>Object.assign((window as unknown as {jobFixture:object}).jobFixture,{travelEnabled:true,travelOnly:true}));
    const job:Point=[-87.91,30.51],start:Point=[-87.916,30.516];
    const hardware:Point=[-87.909,30.5106],plumbing:Point=[-87.89,30.54];
    const tile=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    const places=[{name:'Sample Hardware',location:'1 Fixture Road',point:hardware},
      {name:'Test Plumbing',location:'2 Fixture Road',point:plumbing}];
    const lookups:string[]=[],routes:unknown[][]=[];
    let proceed=()=>{};
    const wait=new Promise<void>(done=>proceed=done);
    await page.route('**/api/planned-mileage',async r=>{
      const a=r.request().postDataJSON();
      if(a.op==='map')return r.fulfill({json:{job,images:tiles(jobView(job)).map(()=>tile)}});
      if(a.op==='tiles')return r.fulfill({json:{images:a.tiles.map(()=>tile)}});
      if(a.op==='suppliers'){
        expect(a.base).toBeUndefined();
        lookups.push(a.query??'nearby');
        if(a.query)return r.fulfill({status:503,json:{error:'unavailable'}});
        await wait;
        return r.fulfill({json:{job,suppliers:places}});
      }
      expect(a.op).toBe('route');
      routes.push(a.stops);
      const pts=[start,...a.stops.map((s:unknown)=>s==='job'?job:s),start];
      const lines=pts.slice(1).map((to,i)=>[pts[i],to]);
      return r.fulfill({json:{job,start,lines,miles:a.stops.length===3?3000:a.stops.length===2?2400:1200}});
    });
    await open(page);await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Supplier routing fixture');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    const dialog=page.getByRole('dialog',{name:'Job costs & profit'});
    expect(lookups).toEqual([]);
    await button(page,'Mileage').click();
    const map=dialog.getByRole('group',{name:'Route map'});
    await expect(map).toBeInViewport({ratio:1});
    await dialog.getByLabel('Starting address',{exact:true}).fill('22 Fictional Base');
    await dialog.getByLabel('Cost per mile ($)',{exact:true}).fill('0.50');
    await expect(dialog).toContainText('12 mi round trip');
    proceed();
    const list=dialog.getByRole('region',{name:'Nearby suppliers'});
    await expect(list).toContainText('Test Plumbing');
    await expect(dialog).toContainText('12 mi round trip');
    await expect(button(page,'Suppliers')).toBeInViewport({ratio:1});
    await dialog.screenshot({path:info.outputPath('nearby.png')});
    await button(page,'Jobsite').click();
    const marker=map.locator('g').filter({has:page.locator('title',{hasText:'Sample Hardware'})}).last().locator('circle');
    await expect(marker).toBeVisible();
    const markerLabel=map.locator('text').filter({hasText:'Sample Hardware'});
    await expect(markerLabel).toBeVisible();
    if(mobile)await marker.tap();else await markerLabel.click();
    await expect(dialog).toContainText('24 mi round trip');
    expect(routes[1]).toEqual(['job',hardware]);
    await expect(list.getByRole('button',{name:/Added Sample Hardware/})).toBeDisabled();
    const option=list.getByRole('button',{name:/Add Test Plumbing/});
    if(mobile)await option.tap();else await option.press('Enter');
    await expect(dialog).toContainText('30 mi round trip');
    expect(routes[2]).toEqual(['job',hardware,plumbing]);
    await button(page,'Suppliers').click();
    await expect(map).toBeFocused();
    await map.press('ArrowRight');
    await button(page,'Zoom out').click();
    await page.waitForTimeout(650);
    expect(routes).toHaveLength(3);
    expect(lookups).toEqual(['nearby']);
    await button(page,'Move stop 3 up').click();
    await expect.poll(()=>routes.length).toBe(4);
    expect(routes[3]).toEqual(['job',plumbing,hardware]);
    await expect(button(page,'Save mileage')).toBeEnabled();
    await button(page,'Save mileage').click();
    await expect(dialog).toContainText('Estimated costs saved privately');
    await list.getByText('Find by name…').click();
    await list.getByLabel('Supplier name').fill('No match');
    await list.getByLabel('Supplier name').press('Enter');
    await expect(list).toContainText('Search unavailable');
    await expect(button(page,'Add stop')).toBeEnabled();
    await expect(dialog).toContainText('30 mi round trip');
    await button(page,'Back to nearby suppliers').click();
    await expect(list).toContainText('Test Plumbing');
    expect(lookups).toEqual(['nearby','No match']);
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/Test Plumbing|Sample Hardware|Fixture Road/);
    await dialog.screenshot({path:info.outputPath('suppliers.png')});
  });

  test('Mileage opens directly and saves only current automatic miles without inventing job costs',async({page},info)=>{
    await page.evaluate(()=>Object.assign((window as unknown as {jobFixture:object}).jobFixture,{travelEnabled:true,travelOnly:true}));
    const routes:unknown[][]=[];
    const requests:string[]=[];
    let release=()=>{};
    const wait=new Promise<void>(done=>{release=done;});
    const job:Point=[-87.91,30.51],start:Point=[-87.916,30.516];
    const tile=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    await page.route('**/api/planned-mileage',async r=>{
      const a=r.request().postDataJSON();
      requests.push(a.op);
      if(a.op==='suppliers')return r.fulfill({json:{job,suppliers:[]}});
      if(a.op==='map')return r.fulfill({json:{job,images:tiles(jobView(job)).map(()=>tile)}});
      if(a.op==='tiles')return r.fulfill({json:{images:a.tiles.map(()=>tile)}});
      expect(a.op).toBe('route');
      expect(a.base).toBe('22 Fictional Base');
      routes.push(a.stops);
      const n=routes.length;
      if(n===2)await wait;
      const pts=[start,...a.stops.map((s:unknown)=>s==='job'?job:s),start];
      const lines=pts.slice(1).map((to,i)=>[pts[i],to]);
      await r.fulfill({json:{job,start,lines,miles:n===2?9900:n===3?3000:1200}}).catch(()=>{});
    });
    await open(page);await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Automatic route fixture');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByLabel(/line item 1 description/i).fill('Fictional pump service');
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    await button(page,'Save').click();
    await page.evaluate(()=>Object.assign((window as unknown as {jobFixture:object}).jobFixture,{expense:2000}));
    const enter=async()=>page.getByRole('button',{name:/Job costs & profit/}).click();
    await enter();
    const dialog=page.getByRole('dialog',{name:'Job costs & profit'});
    const mileage=button(page,'Mileage');
    await expect(mileage).toHaveAccessibleDescription(/Geoapify/);
    expect(requests).toHaveLength(0);
    if(mobile)await mileage.tap();else await mileage.press('Enter');
    const map=dialog.getByRole('group',{name:'Route map'});
    await expect(map).toBeInViewport({ratio:1});
    await expect.poll(()=>requests).toEqual(['map','suppliers']);
    const base=dialog.getByLabel('Starting address',{exact:true});
    const rate=dialog.getByLabel('Cost per mile ($)',{exact:true});
    await base.fill('22 Fictional Base');
    await page.waitForTimeout(650);
    expect(routes.length).toBe(0);
    await rate.fill('0.5');
    await expect(dialog).toContainText('12 mi round trip');
    await expect(dialog).toContainText('Projected profit before tax$294.00');
    await button(page,'Save this start and rate as my defaults').click();
    await expect(dialog).toContainText('Private defaults saved');
    await map.press('ArrowRight');
    await page.waitForTimeout(650);
    expect(routes.length).toBe(1);
    await button(page,'Add stop').click();
    if(mobile)await map.tap({position:{x:85,y:70}});else await map.click({position:{x:85,y:70}});
    await expect.poll(()=>routes.length).toBe(2);
    await button(page,'Move stop 2 up').click();
    await expect.poll(()=>routes.length).toBe(3);
    release();
    await expect(dialog).toContainText('30 mi round trip');
    expect(routes[2]).toEqual([routes[1][1],'job']);
    await expect(dialog).not.toContainText('99 mi round trip');
    await expect(dialog).toContainText('$15.00');
    await expect(dialog).toContainText('Projected profit before tax$285.00');
    await expect(dialog.getByText('Mileage only. Materials and labor not entered.').filter({visible:true})).toBeVisible();
    await expect(dialog.getByRole('button',{name:'Save mileage',exact:true})).toBeEnabled();
    await button(page,'Save mileage').click();
    await expect(dialog).toContainText('Estimated costs saved privately');
    await button(page,'Remove stop 1').click();
    await expect(dialog).toContainText('12 mi round trip');
    await expect(dialog).toContainText('Projected profit before tax$294.00');
    await button(page,'Back to costs').click();
    await expect(mileage).toBeFocused();
    await expect(dialog).toContainText('Projected profit$285.00');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button').filter({hasText:'Automatic route fixture'}).click();
    await enter();
    await expect(dialog).toContainText('Projected profit$285.00');
    await expect(dialog).toContainText('Materials & laborUnknown');
    await expect(dialog).toContainText('Recorded expenses$20.00');
    await expect(dialog).toContainText('Working price less recorded costs$280.00');
    await button(page,'Labor and materials').click();
    for(const label of ['Materials ($)','Labor hours','Business cost per hour ($)'])
      await expect(dialog.getByLabel(label,{exact:true})).toHaveValue('');
    await button(page,'Back to costs').click();
    await button(page,'Enter miles').click();
    await expect(dialog.getByLabel('Total miles for this job')).toHaveValue('30');
    await expect(dialog).toContainText('Planned travel · 30 mi$15.00');
    const total=dialog.getByLabel('Total miles for this job');
    await total.fill('40');
    await expect(dialog).toContainText('Projected profit$280.00');
    await total.fill('');
    await expect(dialog).toContainText('Projected profitUnknown');
    await rate.fill('');
    await expect(dialog).toContainText('Projected profitUnknown');
    await rate.fill('0.5');
    await total.fill('30');
    await expect(dialog).toContainText('Projected profit$285.00');
    await button(page,'Back to costs').click();
    await mileage.click();
    await expect(base).toHaveValue('22 Fictional Base');
    await expect(dialog).toContainText('12 mi round trip');
    await expect(dialog).toContainText('Projected profit before tax$294.00');
    await expect(dialog).toContainText('Save replaces');
    await dialog.evaluate(el=>el.scrollTop=0);
    await dialog.screenshot({path:info.outputPath('auto-mileage.png')});
    await page.keyboard.press('Escape');
    await enter();
    await expect(mileage).toBeInViewport({ratio:1});
    await button(page,'Enter miles').click();
    await expect(dialog.getByLabel('Total miles for this job')).toHaveValue('30');
    expect((await calls(page)).some(name=>/invoice|send|payment|expense_submit/.test(name))).toBe(false);
  });

  test('Map stops in the job dialog are private, ordered, stale safe and applied as one round trip',async({page},info)=>{
    await page.evaluate(()=>{(window as unknown as {jobFixture:{travelEnabled:boolean}}).jobFixture.travelEnabled=true;});
    const tile=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=256;canvas.height=256;
      const c=canvas.getContext('2d')!;
      c.fillStyle='#e2eddc';c.fillRect(0,0,256,256);c.fillStyle='#fff';
      for(let i=0;i<256;i+=64){c.fillRect(i,0,5,256);c.fillRect(0,i,256,5);}
      return canvas.toDataURL().split(',')[1];
    });
    let unlock=()=>{};const slow=new Promise<void>(resolve=>{unlock=resolve;});
    const requests:string[]=[];const routes:Array<Array<string|number[]>>=[];
    const job:Point=[-87.91,30.51],start=[-87.916,30.516];
    let tileFailure=false;
    let finishZoom=()=>{};
    const zoomGate=new Promise<void>(done=>{finishZoom=done;});
    await page.route('**/api/planned-mileage',async r=>{
      const req=r.request();
      expect(new URL(req.url()).search).toBe('');
      const args=req.postDataJSON();
      requests.push(args.op);
      if(args.op==='map')return tileFailure?r.fulfill({status:503,json:{error:'route'}}):
        r.fulfill({json:{job,images:tiles(jobView(job)).map(()=>tile)}});
      if(args.op==='tiles')await zoomGate;
      if(args.op==='tiles')return tileFailure?r.fulfill({status:503,json:{error:'route'}}):
        r.fulfill({json:{images:args.tiles.map(()=>tile)}});
      expect(args.op).toBe('route');
      routes.push(args.stops);
      const number=routes.length;
      const pts=[start,...args.stops.map((s:unknown)=>s==='job'?job:s),start];
      const lines=pts.slice(1).map((to,i)=>[pts[i],[-87.913,30.512],to]);
      if(number===2)await slow;
      return r.fulfill({json:{job,start,lines,miles:[0,1200,9999,1450,1100][number]}}).catch(()=>{});
    });
    await open(page);await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Map fixture');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByLabel('Scope of work',{exact:true}).fill('Install the fictional fixture.');
    await page.getByLabel(/line item 1 description/i).fill('Fictional installation');
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    await button(page,'Save').click();
    const panel=page.getByRole('dialog',{name:'Job costs & profit'});
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await button(page,'Labor and materials').click();
    await panel.getByLabel('Materials ($)').fill('40');
    await panel.getByLabel('Labor hours').fill('1');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await button(page,'Back to costs').click();
    await button(page,'Enter miles').click();
    await panel.getByLabel('Cost per mile ($)').fill('0.50');
    await panel.getByText('Map & driving directions').click();
    await panel.getByLabel('Private base address').fill('22 Fictional Base');
    await expect(panel).toContainText('18 Sample Lane');
    await expect(panel).toContainText('shares the service address and the area you view');
    expect(requests).toHaveLength(0);
    await button(page,'Plan on map with Geoapify').click();
    await expect(button(page,'Calculate mileage')).toHaveCount(0);
    const map=panel.getByRole('group',{name:'Route map'});
    const add=button(page,'Add stop');
    await expect(add).toBeEnabled();
    expect(requests).toEqual(['map']);
    await map.click({position:{x:86,y:74}});
    await button(page,'Zoom in').click();
    await expect.poll(()=>requests.length).toBe(2);
    await expect(map.locator('image').first()).toBeVisible();
    await expect(add).toBeDisabled();
    await map.press('ArrowRight');
    await page.waitForTimeout(150);
    finishZoom();
    await expect(add).toBeEnabled();
    // Jobsite restores the opening street view without another tile request.
    const received=requests.length;
    await button(page,'Jobsite').click();
    await expect(add).toBeEnabled();
    await expect(map.locator('circle').first().locator('..')).toHaveAttribute('transform','translate(210 150)');
    expect(requests).toHaveLength(received);
    await map.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await add.click();
    const box=(await map.boundingBox())!;
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);
    const pinX=()=>map.evaluate(e=>e.querySelector('circle')!.getBoundingClientRect().x);
    const from=await pinX();
    const pendingCount=requests.length;
    await page.mouse.down();
    await page.mouse.move(x+42,y,{steps:5});
    expect(Math.round((await pinX())-from)).toBe(42);
    expect(requests.length).toBe(pendingCount);
    await page.mouse.up();
    await button(page,'Cancel pin').click();
    await expect(panel.getByRole('button',{name:/Remove stop/})).toHaveCount(0);
    await expect(add).toBeEnabled();
    await add.click();
    if(mobile)await map.tap({position:{x:90,y:80}});else await map.click({position:{x:90,y:80}});
    await expect(button(page,'Remove stop 2')).toBeVisible();
    await add.click();
    await map.press('Enter');
    await expect(button(page,'Remove stop 3')).toBeVisible();
    expect(routes).toHaveLength(0);
    const calc=button(page,'Calculate route');
    await calc.click();
    await expect(panel).toContainText('Driving distance · 12 mi');
    await expect(panel).toContainText('Planned travel · $6.00');
    await expect(map.locator('polyline')).toHaveCount(4);
    await expect(map.locator('image').first()).toBeVisible();
    await map.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.screenshot({path:info.outputPath('map-simulation.png')});
    await button(page,'Apply route miles').click();
    const miles=panel.getByLabel('Total miles for this job');
    await expect(miles).toHaveValue('12');
    await calc.click();
    await expect.poll(()=>routes.length).toBe(2);
    await button(page,'Move stop 3 up').click();
    unlock();
    await expect(calc).toBeEnabled();
    await expect(panel.getByText(/Driving distance/)).toHaveCount(0);
    await expect(button(page,'Replace miles with route')).toHaveCount(0);
    await expect(miles).toHaveValue('12');
    await calc.click();
    await expect(panel).toContainText('Driving distance · 14.5 mi');
    expect(routes[2]).toEqual(['job',routes[0][2],routes[0][1]]);
    expect(routes[0][1]).not.toEqual(routes[0][2]);
    await button(page,'Replace miles with route').click();
    await expect(miles).toHaveValue('14.5');
    await button(page,'Remove stop 2').click();
    await calc.click();
    await expect(panel).toContainText('Driving distance · 11 mi');
    expect(routes[3]).toEqual(['job',routes[0][1]]);
    await expect(miles).toHaveValue('14.5');
    await button(page,'Close map').click();
    tileFailure=true;
    await button(page,'Plan on map with Geoapify').click();
    await expect(panel).toContainText('Map images unavailable');
    await button(page,'Close map').click();
    await expect(miles).toHaveValue('14.5');
    await expect(panel).toContainText('Projected profit$222.75');
    await button(page,'Save estimated costs').click();
    await expect(panel).toContainText('Estimated costs saved privately');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button').filter({hasText:'Map fixture'}).click();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await expect(panel).toContainText('Projected profit$222.75');
    await expect(panel).toContainText('Recorded expenses$0.00');
    await panel.screenshot({path:info.outputPath('projection.png')});
    await button(page,'Close job costs').click();
    for(const kind of ['estimate','invoice']){
      await button(page,'Preview').click();await button(page,'Preview '+kind).click();
      const frame=page.getByRole('dialog',{name:'PDF preview'}).locator('iframe');
      const pdf=await frame.evaluate(async(el:HTMLIFrameElement)=>new TextDecoder('latin1').decode(await (await fetch(el.src)).arrayBuffer()));
      const text=[...pdf.matchAll(/\((.*?)\)\s*Tj/g)].map(m=>m[1]).join(' ');
      expect(text).toContain('$300.00');
      expect(text).not.toMatch(/Fictional Base|Geoapify|OpenStreetMap|87\.91|30\.51|mileage|profit|222\.75|7\.25/i);
      await button(page,'Close PDF preview').click();
    }
  });

  test('Private road miles require a deliberate calculation and never overwrite manual edits',async({page},info)=>{
    let mode='missing',requests=0;
    let release=()=>{};
    const deferred=new Promise<void>(resolve=>{release=resolve;});
    const sent:Record<string,string>[]=[];
    const source=await page.evaluate(()=>(window as unknown as {routeFixture:Record<string,string>}).routeFixture);
    const paths:string[]=[];
    const handle=mileageHandler({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'codex/servsync-job-closeout-save-20261216',
      VITE_SUPABASE_URL:'https://zpzdkoaubyjtsomccxya.supabase.co',VITE_SUPABASE_ANON_KEY:'mock',SERVSYNC_GEOAPIFY_API_KEY:'mock'},
      async(url,init)=>{
        const args=JSON.parse(String(init?.body));
        if(String(url).endsWith('servsync_owner_job_plan')&&args.p_id===source.plan&&args.p_action==='read')return Response.json({kind:'empty'});
        if(String(url).endsWith('servsync_get_work_draft')&&args.p_draft_id===source.plan)return Response.json({draft:{
          id:source.plan,contractor_id:source.company,subject_type:'local_contact',local_contact_id:source.customer,
          local_home_id:source.rental,status:'active'}});
        if(String(url).endsWith('servsync_get_local_customer_management_detail')&&args.p_local_contact_id===source.customer)
          return Response.json({id:source.customer,contractor_id:source.company,homes:[{id:source.rental,contractor_id:source.company,
            local_contact_id:source.customer,address_line1:'18 Sample Lane',city:'Testville',state:'XY',zip_code:'00000'}]});
        throw Error('Unexpected RPC');
      },async(path,params)=>{
        if(path==='/v1/geocode/search'){
          const i=['22 Fictional Base','18 Sample Lane, Testville, XY 00000','44 Fictional Hardware'].indexOf(params.text);
          if(i===-1)throw Error('Unexpected address');
          return {results:[{result_type:'building',rank:{confidence:1},lat:31+i,lon:-87}]};
        }
        paths.push(params.waypoints);
        const legs=params.waypoints.split('|').slice(1);
        return {results:[{distance_units:'meters',distance:1609.344*(legs.length===2?12:15),legs}]};
      });
    await page.route('**/api/planned-mileage',async route=>{
      requests++;
      const req=route.request();
      expect(req.method()).toBe('POST');
      expect(new URL(req.url()).search).toBe('');
      sent.push(req.postDataJSON());
      if(mode==='missing')return route.fulfill({status:503,json:{error:'unconfigured'}});
      if(mode==='failed')return route.fulfill({status:503,json:{error:'route'}});
      if(mode==='slow'){
        await deferred;
        return route.fulfill({json:{round:9999,storeMiles:9999}}).catch(()=>{});
      }
      const response=await handle(new Request(req.url(),{method:'POST',headers:req.headers(),body:req.postData()}));
      return route.fulfill({status:response.status,json:await response.json()});
    });
    await page.evaluate(()=>{(window as unknown as {jobFixture:{travelEnabled:boolean}}).jobFixture.travelEnabled=true;});
    await open(page);
    await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Fictional fixture');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByLabel('Scope of work',{exact:true}).fill('Replace the fictional valve.');
    await page.getByLabel(/line item 1 description/i).fill('Fictional service');
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    await button(page,'Save').click();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    const panel=page.getByRole('region',{name:'Job costs and profit'});
    await button(page,'Labor and materials').click();
    await panel.getByLabel('Materials ($)').fill('40');
    await panel.getByLabel('Labor hours').fill('1');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await button(page,'Back to costs').click();
    await button(page,'Enter miles').click();
    await panel.getByLabel('Cost per mile ($)').fill('0.50');
    await panel.getByLabel('Total miles for this job').fill('10');
    await panel.getByText('Map & driving directions').click();
    await expect(panel).toContainText('18 Sample Lane');
    await expect(panel).not.toContainText('1 Other Place');
    const calculate=button(page,'Calculate mileage');
    await expect(calculate).toHaveAccessibleDescription(/Calculate mileage sends your base and service addresses to Geoapify/);
    await expect(panel.getByText(/Calculate mileage sends your base and service addresses/)).toBeVisible();
    await panel.getByLabel('Private base address').fill('22 Fictional Base');
    expect(requests).toBe(0);
    await button(page,'Calculate mileage').click();
    await expect(panel).toContainText('isn’t connected');
    await expect(panel.getByLabel('Total miles for this job')).toHaveValue('10');
    mode='failed';
    await button(page,'Calculate mileage').click();
    await expect(panel).toContainText('Couldn’t verify the route');
    await panel.getByLabel('Enter miles').selectOption('trips');
    await panel.getByLabel('Miles per visit',{exact:true}).fill('10');
    await panel.getByLabel('Visits',{exact:true}).fill('2');
    await panel.getByLabel('Hardware store').selectOption('detour');
    await panel.getByLabel('Visits with detour').fill('2');
    await panel.getByLabel('Hardware store address').fill('44 Fictional Hardware');
    await expect(calculate).toHaveAccessibleDescription(/sends your base, service and hardware store addresses to Geoapify/);
    mode='slow';
    await button(page,'Calculate mileage').click();
    await expect.poll(()=>requests).toBe(3);
    await panel.getByLabel('Miles per visit',{exact:true}).fill('11');
    release();
    await expect(button(page,'Use these miles')).toHaveCount(0);
    mode='success';
    await button(page,'Calculate mileage').click();
    await expect(panel).toContainText('30 miles estimated');
    await expect(panel.getByLabel('Miles per visit',{exact:true})).toHaveValue('11');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const result=panel.getByRole('status').filter({hasText:'30 miles estimated'});
    const attribution=result.locator('+ p');
    await expect(attribution).toHaveText('Powered by Geoapify · © OpenStreetMap contributors');
    for(const [name,url] of [['Geoapify','https://www.geoapify.com/'],['OpenStreetMap contributors','https://www.openstreetmap.org/copyright']]){
      const link=attribution.getByRole('link',{name,exact:true});
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href',url);
      await expect(link).toHaveAttribute('rel','noreferrer');
    }
    await result.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await expect(attribution).toBeInViewport({ratio:1});
    await expect(page.getByTestId('job-sheet')).not.toContainText(/Geoapify|OpenStreetMap|Calculate mileage/);
    await page.screenshot({path:info.outputPath('routing.png')});
    const checkPrivateRouteExcludedFromPdfs=async()=>{
      await button(page,'Close job costs').click();
      for(const kind of ['estimate','invoice']){
        await button(page,'Preview').click();
        await button(page,'Preview '+kind).click();
        const frame=page.getByRole('dialog',{name:'PDF preview'}).locator('iframe');
        const pdf=await frame.evaluate(async(el:HTMLIFrameElement)=>new TextDecoder('latin1').decode(await (await fetch(el.src)).arrayBuffer()));
        const text=[...pdf.matchAll(/\((.*?)\)\s*Tj/g)].map(m=>m[1]).join(' ');
        expect(text).toContain('$300.00');
        expect(text).not.toMatch(/Fictional Base|Fictional Hardware|Geoapify|OpenStreetMap|driving directions|mileage|margin|\$(15|85|215)\.00/i);
        await button(page,'Close PDF preview').click();
      }
    };
    await checkPrivateRouteExcludedFromPdfs();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await button(page,'Use these miles').click();
    await expect(panel.getByLabel('Miles per visit',{exact:true})).toHaveValue('12');
    await expect(panel.getByLabel('Extra miles per visit')).toHaveValue('3');
    await expect(panel).toContainText('Projected profit$215.00');
    await expect(panel).toContainText('Recorded expenses$0.00');
    await expect(panel).toContainText('No invoice issued');
    await button(page,'Save estimated costs').click();
    await expect(panel).toContainText('Estimated costs saved privately');
    expect(Object.keys(sent[3]).sort()).toEqual(['base','customer','draft','fingerprint','kind','property','store']);
    expect(sent[3].kind).toBe('detour');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Fictional fixture/}).click();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await button(page,'Enter miles').click();
    await expect(panel).toContainText('Projected profit$215.00');
    await panel.getByText('Map & driving directions').click();
    await expect(panel.getByLabel('Private base address')).toHaveValue('');
    await expect(panel.getByLabel('Hardware store address')).toHaveValue('');
    expect(requests).toBe(4);
    expect(paths).toEqual(['31,-87|32,-87|31,-87','31,-87|33,-87|32,-87|31,-87']);
    await checkPrivateRouteExcludedFromPdfs();
    expect((await calls(page)).some(name=>/invoice|send|payment|expense_submit/.test(name))).toBe(false);
  });

  for(const persistent of [false,true]) test('Owner plans travel while estimating · '+(persistent?'simulated storage':'preview only'),async({page},info)=>{
    await page.evaluate(enabled=>{
      (window as unknown as {jobFixture:{travelEnabled:boolean}}).jobFixture.travelEnabled=enabled;
    },persistent);
    await open(page);
    await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Fictional valve service');
    await expect(button(page,'Add expense')).toBeVisible();
    await page.getByLabel('Scope of work',{exact:true}).fill('Install the synthetic fixture.');
    await page.getByLabel(/line item 1 description/i).fill('Fictional installation');
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    await button(page,'Save').click();
    await button(page,'Add expense').click();
    await page.getByRole('dialog').getByLabel('Amount ($)').fill('20');
    await button(page,'Record expense').click();
    await button(page,'Close expenses').click();
    const panel=page.getByRole('region',{name:'Job costs and profit'});
    const expand=async()=>{
      await page.getByRole('button',{name:/Job costs & profit/}).click();
      await button(page,'Enter miles').click();
    };
    await expand();
    await panel.getByLabel('Total miles for this job').fill('30');
    await panel.getByLabel('Cost per mile ($)').fill('0.50');
    await expect(panel).toContainText('Planned travel · 30 mi$15.00');
    await expect(panel).toContainText('Materials and labor not entered');
    await expect(panel).toContainText('Projected profit$285.00');
    await button(page,persistent?'Save estimated costs':'Save materials and labor only').click();
    await expect(panel.getByLabel('Materials ($)')).toBeFocused();
    await expect(panel.getByText('Required. Enter 0 for none.')).toHaveCount(3);
    await panel.getByLabel('Materials ($)').fill('40');
    await expect(panel).toContainText('Projected profitUnknown');
    await panel.getByLabel('Labor hours').fill('1');
    await panel.getByLabel('Business cost per hour ($)').fill('30');
    await expect(panel).toContainText('Total planned costs$85.00');
    await expect(panel).toContainText('Projected profit$215.00');
    await expect(panel).toContainText('Working price less recorded costs$280.00');
    await expect(panel).toContainText('No invoice issued');
    await button(page,'Close job costs').click();
    await page.getByLabel(/line item 1 unit price/i).fill('320');
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await expect(panel).toContainText('Projected profit$235.00');
    await button(page,'Close job costs').click();
    await page.getByLabel(/line item 1 unit price/i).fill('300');
    if(await button(page,'Save').isEnabled()) await button(page,'Save').click();
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await button(page,'Back to costs').click();
    await button(page,'Enter miles').click();
    await panel.getByLabel('Enter miles').selectOption('trips');
    await panel.getByLabel('Miles per visit',{exact:true}).fill('12');
    await panel.getByLabel('Visits',{exact:true}).fill('2');
    await panel.getByLabel('Hardware store').selectOption('round');
    await panel.getByLabel('Miles per store run').fill('6');
    await expect(panel).toContainText('Planned travel · 30 mi$15.00');
    await panel.getByLabel('Hardware store').selectOption('detour');
    await panel.getByLabel('Extra miles per visit').fill('6');
    await expect(panel).toContainText('Projected profit$215.00');
    await expect(page.getByTestId('job-sheet')).not.toContainText(/Planned travel|Projected margin|Cost per mile/);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await button(page,'Back to costs').click();
    await page.getByRole('dialog',{name:'Job costs & profit'}).evaluate(el=>el.scrollTop=0);
    await expect(panel.getByText('$215.00',{exact:true})).toBeVisible();
    await expect(panel.getByText('$280.00',{exact:true})).toBeVisible();
    await expect(button(page,'Mileage')).toBeInViewport({ratio:1});
    await page.screenshot({path:info.outputPath('cost-summary.png')});
    await button(page,'Enter miles').click();
    await page.getByRole('dialog',{name:'Job costs & profit'}).screenshot({path:info.outputPath('planned.png')});
    await button(page,'Close job costs').click();
    for (const kind of ['estimate','invoice']) {
      await button(page,'Preview').click();
      await button(page,'Preview '+kind).click();
      const frame=page.getByRole('dialog',{name:'PDF preview'}).locator('iframe');
      const pdf=await frame.evaluate(async(el:HTMLIFrameElement)=>new TextDecoder('latin1').decode(await (await fetch(el.src)).arrayBuffer()));
      const text=[...pdf.matchAll(/\((.*?)\)\s*Tj/g)].map(m=>m[1]).join(' ');
      expect(text).toContain('$300.00');
      expect(text).not.toMatch(/mileage|planned travel|margin|store run|detour|\$(15|85|215|280)\.00/i);
      await button(page,'Close PDF preview').click();
    }
    await page.getByRole('button',{name:/Job costs & profit/}).click();
    await button(page,persistent?'Save estimated costs':'Save materials and labor only').click();
    await expect(panel).toContainText(persistent?'Estimated costs saved privately':'Materials and labor saved. Mileage is still a preview.');
    await expect(panel).toContainText('Projected profit$215.00');
    await button(page,'Close job costs').click();
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Fictional valve service/}).click();
    await expand();
    await expect(panel).toContainText('Working price less recorded costs$280.00');
    await expect(panel).toContainText(persistent?'Projected profit$215.00':'Projected profit$230.00');
    if(persistent) {
      const assertTravel=async()=>{
        await expect(panel.getByLabel('Extra miles per visit')).toHaveValue('6');
        await expect(panel).toContainText('Total planned costs$85.00');
        await expect(panel).toContainText('Projected profit$215.00');
        await expect(panel).toContainText('Working price less recorded costs$280.00');
        await expect(panel).toContainText('No invoice issued');
      };
      const revisit=async()=>{
        await button(page,'Back to Work').click();
        await page.getByRole('button',{name:/Fictional valve service/}).click();
        await expand();
        await assertTravel();
      };
      await assertTravel();
      await button(page,'Close job costs').click();
      await button(page,'Close job').click();
      await expect(page.getByRole('dialog')).toContainText('Working price less recorded costs$280.00');
      await button(page,'Confirm close').click();
      await expect(button(page,'Reopen job')).toBeVisible();
      await revisit();
      await button(page,'Close job costs').click();
      page.once('dialog',dialog=>dialog.accept());
      await button(page,'Reopen job').click();
      await expect(button(page,'Close job')).toBeEnabled();
      await revisit();
    }
    else await expect(panel.getByLabel('Total miles for this job')).toHaveValue('');
    expect((await calls(page)).some(name=>/invoice|send|payment/.test(name))).toBe(false);
  });

  test('Saved job closes and reopens independently before billing or completing real items',async({page},info)=>{
    await open(page);
    await select(page);
    await page.getByLabel('Job title',{exact:true}).fill('Synthetic drain');
    const before=await anchors(page);
    await button(page,'Close job').click();
    await expect(page.getByRole('dialog')).toContainText('No invoice');
    await button(page,'Cancel').click();
    await expect(button(page,'Close job')).toBeEnabled();
    await button(page,'Close job').click();
    await button(page,'Confirm close').click();
    await expect(button(page,'Reopen job')).toBeVisible();
    await expect(button(page,'Save')).toBeDisabled();
    await expect(button(page,'Send as')).toBeDisabled();
    await expect(page.getByLabel(/line item 1 description/i)).toBeDisabled();
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    expect((await anchors(page)).lines).toEqual(before.lines);
    await page.screenshot({path:info.outputPath('closed-plan.png'),fullPage:true});
    await button(page,'Back to Work').click();
    const row=page.getByRole('button',{name:/Synthetic drain/});
    await expect(row).toContainText('Closed');
    await row.click();
    page.once('dialog',dialog=>dialog.accept());
    await button(page,'Reopen job').click();
    await expect(button(page,'Close job')).toBeEnabled();
    await page.getByLabel(/line item 1 description/i).fill('Fictional fitting');
    await page.getByLabel(/line item 1 unit price/i).fill('120');
    await button(page,'Add line').click();
    await page.getByLabel(/line item 2 description/i).fill('Fictional fitting');
    await page.getByLabel(/line item 2 unit price/i).fill('80');
    await button(page,'Save').click();
    await page.getByText('Work items · 2 open').click();
    await expect(button(page,'Mark complete: Fictional fitting · 1 × $120.00')).toBeVisible();
    await button(page,'Mark complete: Fictional fitting · 1 × $80.00').click();
    await expect(page.getByRole('dialog')).toContainText('1 × $80.00');
    await expect(page.getByRole('dialog')).toContainText('Other items stay open');
    await button(page,'Cancel').click();
    expect(await commits(page)).toBe(2);
    expect((await calls(page)).some(n=>/launch|invoice|send|payment/.test(n))).toBe(false);
  });

  test('Equipment details and line hours survive New Job, mode changes, Save and PDF previews', async({page},info)=>{
    const errors:string[]=[];
    page.on('pageerror', error=>errors.push(error.message));
    await open(page);
    await select(page);
    const row=page.getByTestId('draft-compact-line').first();
    const input=(label:string)=>row.getByLabel('Job line item 1 '+label,{exact:true});
    const toggle=row.getByRole('button',{name:/job line item 1 more details/});
    const expand=async()=>{
      await expect(toggle).toHaveAttribute('aria-expanded','false');
      await expect(toggle).toContainText('Details');
      if(mobile) await toggle.tap(); else await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded','true');
    };
    const sums=page.locator('.job-sums');
    const reopen=async()=>{
      await expect(page.getByTestId('job-document-banner')).toContainText('Saved');
      await button(page,'Back to Work').click();
      await page.getByRole('button',{name:/Pump service/}).click();
      await expect(input('model')).toHaveCount(0);
      await expand();
      await expect(input('model')).toHaveValue('PX-24');
      await expect(input('serial number')).toHaveValue('0009-xY');
      await expect(input('labor hours')).toHaveValue('1.5');
      await expect(input('internal notes')).toHaveValue('NEVER-IN-DOCUMENT');
    };
    await page.getByLabel('Scope of work',{exact:true}).fill('Install the pump and check water flow.');
    await input('description').fill('Circulator pump');
    await input('unit price').fill('80');
    await expand();
    await expect(row).toContainText('Choose Material or Service / Other');
    await input('type').selectOption('material');
    await input('model').fill('PX-24');
    await input('serial number').fill('0009-xY');
    await input('labor hours').fill('1.5');
    await input('internal notes').fill('NEVER-IN-DOCUMENT');
    await expect(row).toContainText('customer documents');
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('expanded.png'),fullPage:true});
    await toggle.press('Space');
    await expect(toggle).toContainText('1.5 hr');
    await button(page,'Labor pricing').click();
    await page.getByLabel('Job labor rate').fill('80');
    await button(page,'Apply pricing').click();
    await expect(sums).toContainText('Total$200.00');
    await page.getByLabel('Job title',{exact:true}).fill('Pump service');
    await reopen();
    await input('type').selectOption('labor');
    await toggle.click();
    await button(page,'Save').click();
    await expect(input('labor hours')).toBeFocused();
    await expect(input('labor hours')).toHaveValue('1.5');
    await input('type').selectOption('other');
    await expect(input('labor hours')).toHaveValue('1.5');
    await button(page,'Labor pricing').click();
    await button(page,'Whole job').click();
    await page.getByLabel('Job total labor hours').fill('2');
    await button(page,'Apply pricing').click();
    await expect(sums).toContainText('Total$240.00');
    await button(page,'Save').click();
    await reopen();
    await expect(input('type')).toHaveValue('other');
    await expect(row).toContainText('Whole job hours apply instead');
    await expect(sums).toContainText('Total$240.00');
    await button(page,'Labor pricing').click();
    await button(page,'By line item').click();
    await button(page,'Apply pricing').click();
    await expect(sums).toContainText('Total$200.00');
    await button(page,'Save').click();
    await reopen();
    await toggle.click();
    await expect(sums).toContainText('Total$200.00');
    await page.screenshot({path:info.outputPath('collapsed.png'),fullPage:true});
    const prior=await calls(page);
    expect(prior.filter(name=>name==='servsync_save_work_draft')).toHaveLength(3);
    for(const kind of ['estimate','invoice']) {
      await button(page,'Preview').click();
      await button(page,'Preview '+kind).click();
      const frame=page.getByRole('dialog',{name:'PDF preview'}).locator('iframe');
      await expect(frame).toBeVisible();
      const pdf=await frame.evaluate(async (el:HTMLIFrameElement)=>{
        const data=await (await fetch(el.src)).arrayBuffer();
        return new TextDecoder('latin1').decode(data);
      });
      expect(pdf).toMatch(/^%PDF-/);
      const text=[...pdf.matchAll(/\((.*?)\)\s*Tj/g)].map(m=>m[1]).join(' ');
      for(const value of ['PX-24','0009-xY','Labor hours: 1.5','$200.00','18 Sample Lane']) expect(text).toContain(value);
      expect(text).not.toMatch(/NEVER-IN-DOCUMENT|Job costs|Add expense|1 Other Place/);
      await button(page,'Close PDF preview').click();
    }
    expect((await calls(page)).slice(prior.length).every(name=>name==='servsync_list_local_customer_summaries')).toBe(true);
    expect(errors).toEqual([]);
  });

  test('Customer labor pricing stays separate from private costs across a save and reopen', async({page},info)=>{
    await open(page);
    await select(page);
    await page.getByLabel('Scope of work',{exact:true}).fill('Replace the kitchen faucet and test for leaks.');
    const item=(n:number,field:string)=>page.getByLabel('Job line item '+n+' '+field,{exact:true});
    const prices=page.locator('.job-sums');
    const setMaterial=async(n:number,description:string,quantity:string,amount:string)=>{
      if(n>1) await button(page,'Add line').click();
      await item(n,'description').fill(description);
      await item(n,'quantity').fill(quantity);
      await item(n,'unit price').fill(amount);
      await button(page,'Show job line item '+n+' more details').click();
      await item(n,'type').selectOption('material');
      await button(page,'Hide job line item '+n+' more details').click();
    };
    await setMaterial(1,'Kitchen faucet','1','68.00');
    await setMaterial(2,'Supply lines','2','6.00');
    await button(page,'Labor pricing').click();
    const dialog = page.getByRole('dialog',{name:'Labor pricing'});
    await button(page,'Whole job').click();
    await dialog.getByLabel('Job total labor hours').fill('1.5');
    const rate=dialog.getByLabel('Job labor rate');
    await rate.fill('');
    await expect(dialog).toContainText('Add a rate');
    await rate.fill('0');
    await expect(dialog).toContainText('$0.00');
    await rate.fill('80');
    await expect(dialog).toContainText('$120.00');
    await button(page,'Apply pricing').click();
    await expect(prices).toContainText('$200.00');
    await page.getByLabel('Job title',{exact:true}).fill('Faucet replacement');
    await expect(button(page,'Add expense')).toBeVisible();
    await button(page,'Back to Work').click();
    await page.getByRole('button',{name:/Faucet replacement/}).click();
    await expect(page.getByTestId('job-contact')).toContainText('18 Sample Lane');
    await expect(prices).toContainText('$200.00');
    await expect(page.getByTestId('job-sheet')).not.toContainText(/Job costs|Add expense|Private notes/);
    await expect(button(page,'View job expenses')).toContainText('(0)');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    const layout=async (name:string)=>{
      await expect(page.getByTestId('job-contact')).toContainText('18 Sample Lane');
      await expect(page.getByTestId('job-contact')).not.toContainText('1 Other Place');
      await expect(button(page,'View job expenses')).toContainText('(0)');
      await expect(page.getByTestId('job-sheet')).not.toContainText(/NEVER-IN-DOCUMENT|Add expense|Job costs/);
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      const marks=await page.evaluate(()=>['.job-mast','.job-contact','.job-scope','.job-heading','.job-columns',
        '.job-after-lines','.job-sums','.job-documents','.job-operations'].map(selector=>{
        const box=document.querySelector(selector)!.getBoundingClientRect();
        return [box.x,box.y,box.width];
      }));
      expect(marks.map(mark=>mark[1])).toEqual(marks.map(mark=>mark[1]).sort((a,b)=>a-b));
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:info.outputPath(name+'.png'),fullPage:true});
      return marks;
    };
    const saved=await layout('saved-job');
    await button(page,'Labor pricing').click();
    await expect(dialog).toContainText('$120.00');
    await page.screenshot({path:info.outputPath('labor-pricing.png')});
    await button(page,'By line item').click();
    await button(page,'Cancel').click();
    await expect(prices).toContainText('$200.00');
    await button(page,'Labor pricing').click();
    await button(page,'By line item').click();
    await expect(dialog).toContainText('All use this rate');
    await button(page,'Apply pricing').click();
    await expect(prices).toContainText('Total$80.00');
    await button(page,'Show job line item 1 more details').click();
    await item(1,'labor hours').fill('0.5');
    await button(page,'Hide job line item 1 more details').click();
    await button(page,'Add line').click();
    await item(3,'description').fill('Separate labor');
    await item(3,'unit price').fill('25');
    await expect(prices).toContainText('Total$145.00');
    await button(page,'Labor pricing').click();
    await expect(dialog).toContainText('$40.00');
    await expect(dialog).toContainText('Priced Labor lines add $25.00 separately.');
    await rate.fill('');
    await button(page,'Apply pricing').click();
    await button(page,'Preview').click();
    await button(page,'Preview estimate').click();
    await expect(rate).toBeFocused();
    await rate.fill('0');
    await button(page,'Apply pricing').click();
    await expect(prices).toContainText('Total$105.00');
    expect(await commits(page)).toBe(1);
    // Continue from the saved fixture, replacing the unsaved labor experiments with
    // its original $200 snapshot. Only simulate the backend output and status.
    for (const stage of ['draft','sent','accepted','active','invoiced','completed','resumed']) {
      if (stage==='completed') {
        await button(page,'Close job').click();
        await button(page,'Confirm close').click();
        await expect(button(page,'Reopen job')).toBeVisible();
      } else if (stage==='resumed') {
        page.once('dialog',d=>d.accept());
        await button(page,'Reopen job').click();
        await expect(button(page,'Close job')).toBeVisible();
      } else await page.evaluate(phase=>(window as unknown as {showOutput:(value:string)=>void}).showOutput(phase),stage);
      await expect(page.locator('.job-sums')).toContainText('$200.00');
      const marks=await layout(stage);
      // Document controls and the private row retain their own slots.
      for(const [n,mark] of marks.entries()){
        expect(mark[0]).toBe(saved[n][0]);
        expect(mark[2]).toBe(saved[n][2]);
        expect(Math.abs(mark[1]-saved[n][1]),stage+' landmark '+n).toBeLessThanOrEqual(5);
      }
      if(stage==='draft'||stage==='active') {
        await button(page,stage==='draft'?'Edit estimate':'Job details').click();
        await expect(page.getByRole('region',{name:'Edit saved work'})).toBeVisible();
        await expect(page.getByTestId('job-sheet')).toHaveCount(1);
        page.once('dialog',d=>d.accept());
        await button(page,'Back to job').click();
      }
      if(stage==='invoiced'||stage==='completed'||stage==='resumed'){
        await expect(page.locator('main')).toHaveAttribute('data-billing','draft:0');
        await button(page,'Activity, billing and document details').click();
        await expect(page.getByRole('region',{name:'Approved pricing'})).toContainText('Paid $0.00');
        await button(page,'Activity, billing and document details').click();
        await button(page,'Preview').click();
        await expect(button(page,'Preview estimate')).toBeVisible();
        await expect(button(page,'Preview invoice')).toBeVisible();
        await button(page,'Close Preview').click();
      }
    }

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
      await expect(button(page,'Send as')).toBeDisabled();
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
