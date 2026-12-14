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
