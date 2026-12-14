import { expect, test } from '@playwright/test';

test.use({browserName:'webkit',isMobile:true,hasTouch:true,viewport:{width:390,height:844}});

for (const kind of ['estimate','invoice']) {
  test(kind + ' homeowner portal distinguishes an available card, explicit detail open and contractor history',async({page,baseURL})=>{
    test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL),'Local Vite fixture only');
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin ? route.continue():route.abort());
    await page.goto('/');
    await page.evaluate(async kind=>{
      const load=new Function('path','return import(path)');
      const react=(await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
      const dom=(await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
      const {PortalActivity,HomeownerPortalCard}=await load('/src/features/work/PortalActivity.tsx');
      const doc={id:'exact-id',status:kind==='invoice'?'paid':'sent',homeowner_user_id:'home',updated_at:'2026-12-12T01:00:00Z',
        ...(kind==='invoice'?{invoice_type:'total'}:{})};
      const stamp='2026-12-12T02:00:00Z';
      const log=document.createElement('output');
      const el=document.createElement('div');
      document.body.replaceChildren(log,el);
      const client={rpc:async(name:string,args:Record<string,string>)=>{
        if(name!=='servsync_job_portal_event'||args.p_kind!==kind||args.p_id!==doc.id||args.p_version!==doc.updated_at) throw Error();
        log.textContent+=' '+args.p_action;
        return {data:args.p_action==='status'?{id:doc.id,kind,sent_at:stamp,delivered_at:stamp,opened_at:stamp}:null};
      }};
      const root=dom.createRoot(el);
      function setMode(mode:string) {
        root.render(react.createElement('main',null,
          ...['list','open','contractor'].map(v=>react.createElement('button',{key:v,onClick:()=>setMode(v)},v)),
          mode==='contractor'?react.createElement(PortalActivity,{doc,client}):react.createElement(HomeownerPortalCard,
            {doc,client,user:mode==='wrong account'?'other':'home',expanded:mode!=='list'})));
      }
      setMode('wrong account');
    },kind);
    const log=page.locator('output');
    await expect(page.getByText('list',{exact:true})).toBeVisible();
    await expect(log).toHaveText('');
    await page.getByText('list',{exact:true}).tap();
    await expect(log).toHaveText('delivered');
    await page.getByText('open',{exact:true}).tap();
    await expect(log).toHaveText('delivered opened');
    await page.getByText('contractor',{exact:true}).tap();
    await expect(log).toHaveText('delivered opened status');
    await expect(page.getByText(/First opened/)).toBeVisible();
  });
}

for (const response of ['accepted','declined','paid']) {
  test('open contractor job adopts only a verified '+response+' revision and retains edits',async({page,baseURL})=>{
    test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL),'Local Vite fixture only');
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(baseURL!).origin ? route.continue():route.abort());
    await page.goto('/');
    await page.evaluate(async response=>{
      const load=new Function('path','return import(path)');
      const react=(await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
      const dom=(await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
      const {PortalActivity}=await load('/src/features/work/PortalActivity.tsx');
      const kind=response==='paid'?'invoice':'estimate';
      const old={id:'saved',contractor_id:'business',homeowner_user_id:'recipient',home_id:'rental',
        status:'sent',updated_at:'2026-12-12T01:00:00Z',...(kind==='invoice'?{invoice_type:'total'}:{})};
      const next={...old,status:response,updated_at:'2026-12-12T02:00:00Z'};
      const el=document.createElement('div');
      document.body.replaceChildren(el);
      let phase='initial';
      const client={
        rpc:async(name:string,args:Record<string,string>)=>{
          if(name!=='servsync_job_portal_event'||args.p_action!=='status'||args.p_id!==old.id||args.p_kind!==kind) throw Error();
          const current=args.p_version===next.updated_at;
          if (phase!=='initial' && (!current || phase==='denied')) return {data:null};
          return {data:{id:old.id,kind,sent_at:old.updated_at,delivered_at:old.updated_at,opened_at:current?next.updated_at:null}};
        },
        from(table:string){
          const filters:Record<string,string|null>={};
          const query={
            select:()=>query,
            eq:(key:string,value:string)=>{filters[key]=value;return query;},
            is:(key:string,value:null)=>{filters[key]=value;return query;},
            async maybeSingle(){
              if (table!==kind+'s'||filters.contractor_id!==old.contractor_id||filters.id!==old.id||
                  filters.homeowner_user_id!==old.homeowner_user_id||filters.local_contact_id!==null) throw Error();
              el.dataset.checked=phase;
              return {data:phase==='wrong'?{...next,contractor_id:'other'}:next};
            }
          };
          return query;
        }
      };
      const root=dom.createRoot(el);
      function draw(doc:typeof old){
        const refresh={estimate:'estimate',invoice:'invoice',apply:(previous:typeof old,value:typeof old)=>{
          if(previous!==old || phase!=='verified') el.dataset.invalid='yes';
          draw(value);
        }};
        root.render(react.createElement('main',null,
          react.createElement('input',{'aria-label':'Unsaved note'}),
          react.createElement('output',null,doc.status),
          react.createElement(PortalActivity,{doc,client,refresh,key:doc.updated_at})));
      }
      draw(old);
      window.addEventListener('simulate',e=>{
        phase=(e as CustomEvent).detail;
        window.dispatchEvent(new Event('focus'));
      });
    },response);
    const note=page.getByLabel('Unsaved note');
    await expect(page.getByText(/Delivered to homeowner portal/)).toBeVisible();
    await note.fill('Keep me');
    for(const phase of ['wrong','denied','verified']){
      await page.evaluate(phase=>window.dispatchEvent(new CustomEvent('simulate',{detail:phase})),phase);
      await expect(page.locator('[data-checked]')).toHaveAttribute('data-checked',phase);
      await expect(page.locator('output')).toHaveText(phase==='verified'?response:'sent');
      await expect(page.locator('[data-invalid]')).toHaveCount(0);
      await expect(page.getByText(/Delivered to homeowner portal/)).toBeVisible();
    }
    await expect(page.getByText(/First opened/)).toBeVisible();
    await expect(note).toHaveValue('Keep me');
    await expect(note).toBeFocused();
  });
}
