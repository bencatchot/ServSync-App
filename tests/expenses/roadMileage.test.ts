import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mileageHandler } from '../../api/planned-mileage';
import { paceProvider,roadEstimate,type GeoRead } from '../../server/plannedMileage';
import { plannedTravel,blankTravel } from '../../src/features/expenses/plannedTravel';

const here='https://fictional.invalid';
const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'codex/servsync-job-closeout-save-20261216',
  VITE_SUPABASE_URL:'https://zpzdkoaubyjtsomccxya.supabase.co',VITE_SUPABASE_ANON_KEY:'mock',SERVSYNC_GEOAPIFY_API_KEY:'mock'};
const site='18 Sample Lane\nTestville, XY 00000';
const home={id:randomUUID(),address_line1:'18 Sample Lane',city:'Testville',state:'XY',zip_code:'00000'};
const input={draft:randomUUID(),customer:randomUUID(),property:home.id,base:'22 Sample Base',kind:'detour',store:'44 Sample Shop',
  fingerprint:createHash('sha256').update(site).digest('hex')};
const request=(body=input,token=true,origin=here)=>new Request(here+'/api/planned-mileage',{
  method:'POST',headers:{origin,'content-type':'application/json',...(token?{Authorization:'Bearer fictional'}:{})},
  body:JSON.stringify(body),
});
function roads(log:string[]):GeoRead {
  return async(path,params)=>{
    if(path==='/v1/geocode/search'){
      const i=['22 Sample Base','18 Sample Lane, Testville, XY 00000','44 Sample Shop'].indexOf(params.text);
      assert.notEqual(i,-1);
      return {results:[{result_type:'building',lat:30+i,lon:-88,rank:{confidence:1}}]};
    }
    assert.equal(path,'/v1/routing');
    assert.equal(params.mode,'drive');
    assert.equal(params.units,'metric');
    const {waypoints}=params;
    log.push(waypoints);
    const miles=waypoints.startsWith('31')?6:waypoints.includes('32')?15:12;
    return {results:[{distance:miles*1609.344,distance_units:'meters',legs:waypoints.split('|').slice(1)}]};
  };
}

function mock(role='owner',connected=true,shared=true){
  const company=randomUUID();
  const calls:string[]=[],routes:string[]=[];
  const rpc:typeof fetch=async(url,init)=>{
    assert.equal(String(url).startsWith(env.VITE_SUPABASE_URL+'/rest/v1/rpc/'),true);
    const call=String(url).split('/').pop()!.split('?')[0];
    const args=JSON.parse(String(init?.body));
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer fictional');
    calls.push(call);
    switch(call){
      case 'servsync_owner_job_plan':
        assert.deepEqual(args,{p_action:'read',p_kind:'draft',p_id:input.draft});
        return Response.json({kind:role==='owner'?'empty':'unavailable'});
      case 'servsync_get_work_draft':
        return Response.json({draft:{id:input.draft,status:'active',contractor_id:company,...(connected?
          {subject_type:'connected_homeowner',homeowner_user_id:input.customer,home_id:home.id}:
          {subject_type:'local_contact',local_contact_id:input.customer,local_home_id:home.id})}});
      case 'servsync_get_local_customer_management_detail':
        return Response.json({id:input.customer,contractor_id:company,homes:[{...home,local_contact_id:input.customer,contractor_id:company}]});
      case 'servsync_contractor_connected_homeowners':
        return Response.json([{status:'active',homeowner_user_id:input.customer,permissions:{share_address:true},
          homes:[{...home,id:randomUUID(),address_line1:'10 Wrong Home'}, {...home,share_address:shared}]}]);
      default:throw Error('Unexpected API');
    }
  };
  return {calls,routes,rpc,handle:mileageHandler(env,rpc,roads(routes))};
}
test('only the protected review branch and exact Sandbox, no calls without key or authentication',async()=>{
  const {rpc,calls}=mock();
  for(const change of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'other'},{VITE_SUPABASE_URL:here}]){
    assert.equal((await mileageHandler({...env,...change},rpc,roads([]))(request())).status,404);
  }
  const run=mileageHandler({...env,SERVSYNC_GEOAPIFY_API_KEY:''},rpc,roads([]));
  assert.equal((await run(request())).status,503);
  assert.equal((await run(request(input,false))).status,401);
  assert.equal((await run(request(input,true,'https://other.invalid'))).status,403);
  assert.equal(calls.length,0);
});
test('owner RPC denial, mismatched property and revoked sharing all stop before provider',async()=>{
  for (const role of ['office','tech','homeowner','other company']){
    const {handle,calls,routes}=mock(role);
    assert.equal((await handle(request())).status,403);
    assert.deepEqual(calls,['servsync_owner_job_plan']); assert.equal(routes.length,0);
  }
  const denied=mock('owner',true,false);
  assert.equal((await denied.handle(request())).status,403);
  assert.equal(denied.routes.length,0);
  for (const change of [{property:randomUUID()},{customer:randomUUID()},{fingerprint:'stale'}]){
    const {handle,routes}=mock();
    assert.equal((await handle(request({...input,...change}))).status,403);assert.equal(routes.length,0);
  }
});
test('connected and local exact home, private numeric reply, two detours use extra miles only',async()=>{
  for(const linked of [true,false]){
    const {handle,routes}=mock('owner',linked);
    const response=await handle(request());
    assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control')!,/no-store/);
    const result=await response.json();
    assert.deepEqual(result,{round:1200,storeMiles:300});
    assert.deepEqual(routes,['30,-88|31,-88|30,-88','30,-88|32,-88|31,-88|30,-88']);
    const plan=plannedTravel({...blankTravel,mode:'trips',round:String(result.round/100),visits:'2',
      store:'detour',storeMiles:String(result.storeMiles/100),stops:'2',rate:'.50'},7000,30000);
    assert.equal(plan.margin,21500);
    assert.equal((await handle(request())).status,429);
  }
});
test('independent store run begins and ends at job, visits do not repeat provider calls',async()=>{
  const {handle,routes}=mock();
  assert.deepEqual(await (await handle(request({...input,kind:'round'}))).json(),{round:1200,storeMiles:600});
  assert.deepEqual(routes,['30,-88|31,-88|30,-88','31,-88|32,-88|31,-88']);
  const direct=mock();
  assert.deepEqual(await (await direct.handle(request({...input,kind:'none',store:''}))).json(),{round:1200,storeMiles:0});
  assert.equal(direct.routes.length,1);
});
test('ambiguous, incomplete or failed routes cannot be substituted with zero or leak provider diagnostics',async()=>{
  const point={result_type:'building',lat:33,lon:-88,rank:{confidence:1}};
  for(const results of [[],[point,point],[{...point,result_type:'street'}],[{...point,rank:{confidence:0.1}}]]){
    await assert.rejects(roadEstimate(input.base,site,'none','',async()=>({results}),new AbortController().signal));
  }
  const {rpc}=mock();
  const res=await mileageHandler(env,rpc,async()=>{throw Error('raw private address')})(request());
  assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'route'});
});

import {jobView,frame,offset,screen,tiles,type Point} from '../../src/features/expenses/routeView';
test('map rechecks owner, sharing and exact property before any provider read',async()=>{
  for(const setup of [mock('office'),mock('homeowner'),mock('owner',true,false)]){
    for(const data of [{op:'map'},{op:'tiles',z:10,tiles:[[3,1]]},{op:'route',stops:['job']}]){
      const res=await setup.handle(request({...input,...data}));
      assert.equal(res.status,403);
      assert.equal(setup.routes.length,0);
    }
  }
  const {handle}=mock();
  for(const data of [{op:'tiles',z:25,tiles:[[3,1]]},{op:'tiles',z:11,tiles:[[0,0],[100,1]]},
    {op:'tiles',z:10,tiles:[[-1,2]]},{op:'tiles',z:10,tiles:[['https://example.org',1]]},
    {op:'route',stops:[[2,3]]},{op:'route',stops:['job',[2,91]]},{op:'route',stops:['job','job']},
    {op:'route',stops:['job',...Array(5).fill([12,23])]}]){
    assert.equal((await handle(request({...input,...data}))).status,400);
  }
});
test('fixed XYZ tiles. Bounded fetches, no custom upstream or arbitrary paths',async()=>{
  const {rpc}=mock();let total=0;
  const handle=mileageHandler(env,rpc,async(path,params)=>{
    assert.match(path,/^\/v1\/tile\/osm-carto\/13\/420[0-2]\/650[0-2]@2x\.png$/);
    assert.deepEqual(params,{});total++;return 'iVBORw0KGgo';
  });
  const payload={...input,op:'tiles',z:14,tiles:[[4200,6500]],url:'https://example.invalid'};
  for(let i=0;i<48;i++)assert.equal((await handle(request(payload))).status,200);
  assert.equal((await handle(request(payload))).status,429);
  assert.equal(total,48);
});
test('Geoapify lat,lon request and longitude-first leg geometry, all bends and pins inside the displayed frame',async()=>{
  const {rpc}=mock();const ways:string[]=[];
  const points:Point[]=[[-87.1,30.15],[-87.14,30.16],[-87.09,30.18],[-87.1,30.15]];
  const lines=points.slice(1).map((end,i)=>[points[i],[-87.13,30.11],end]);
  const handle=mileageHandler(env,rpc,async(path,args)=>{
    if(path==='/v1/geocode/search'){
      const [lon,lat]=args.text===input.base?points[0]:points[2];
      return {results:[{result_type:'building',rank:{confidence:1},lat,lon}]};
    }
    assert.equal(args.format,'geojson');
    ways.push(args.waypoints);
    return {features:[{properties:{distance:16093.44,distance_units:'meters',legs:[{},{},{}]},
      geometry:{type:'MultiLineString',coordinates:lines}}]};
  });
  const res=await handle(request({...input,...{op:'route',stops:[points[1],'job']}}));
  assert.equal(res.status,200);assert.match(res.headers.get('Cache-Control')!,/no-store/);
  assert.deepEqual(ways,['30.15,-87.1|30.16,-87.14|30.18,-87.09|30.15,-87.1']);
  assert.deepEqual(await res.json(),{job:points[2],start:points[0],lines,miles:1000});
  const bounds=frame([...points,...lines.flat()]);
  for(const p of [...points,...lines.flat()]){
    const [x,y]=screen(p,bounds);assert.ok(x>=31&&x<=389&&y>=31&&y<=269);
    const [lon,lat]=offset(bounds,x-210,y-150);
    assert.ok(Math.abs(p[0]-lon)<1e-8&&Math.abs(p[1]-lat)<1e-8);
  }
  assert.ok(tiles(bounds).length<=9);
});

test('initial viewport is one job-scoped read with bounded concurrent tiles and no location URL',async()=>{
  const {rpc}=mock();
  let count=0,peak=0,pending=0;
  const center:Point=[-87.86,30.51];
  const opening=jobView(center);
  assert.equal(opening.zoom,17);
  assert.deepEqual(screen(center,opening),[210,150]);
  const initial=tiles(opening);
  assert.ok(initial.length>1&&initial.length<=4);
  const handle=mileageHandler(env,rpc,async path=>{
    count++;
    if(path==='/v1/geocode/search')return {results:[{result_type:'building',rank:{confidence:1},lon:center[0],lat:center[1]}]};
    assert.match(path,/^\/v1\/tile\/osm-carto\/16\/\d+\/\d+@2x\.png$/);
    peak=Math.max(peak,++pending);
    await new Promise(done=>setTimeout(done,10));
    pending--;
    return 'iVBORw0KGgo';
  });
  const res=await handle(request({...input,...{op:'map'}}));
  assert.equal(res.status,200);
  assert.match(res.headers.get('Cache-Control')!,/no-store/);
  assert.deepEqual(await res.json(),{job:center,images:initial.map(()=>'iVBORw0KGgo')});
  assert.equal(peak,initial.length);
  assert.equal(count,initial.length+1);
  for(let zoom=8;zoom<=18;zoom++){
    const cells=tiles({center,zoom});
    assert.ok(cells.length<=(zoom===8?9:4));
    assert.ok(cells.some(t=>t.x<=0&&t.y<=0&&t.x+t.size>0&&t.y+t.size>0));
    assert.ok(cells.some(t=>t.x<=420&&t.y<=300&&t.x+t.size>=420&&t.y+t.size>=300));
  }
});
test('map and routing reads share a five-start rolling budget and discard cancelled queue entries',async()=>{
  const starts:number[]=[];
  const read=paceProvider(async()=>{starts.push(performance.now());return {};});
  const stop=new AbortController(),open=new AbortController();
  const values=Array.from({length:7},(_,i)=>read('tile',{},i===5?stop.signal:open.signal));
  stop.abort();
  assert.equal(starts.length,5);
  const results=await Promise.allSettled(values);
  assert.equal(results[5].status,'rejected');
  assert.equal(starts.length,6);
  assert.ok(starts[5]-starts[0]>=1000);
});

test('Mapbox preview requires the owner and exact shared job, and only returns a public token',async()=>{
  const publicEnv={...env,SERVSYNC_GEOAPIFY_API_KEY:'',SERVSYNC_MAPBOX_PUBLIC_TOKEN:'pk.fixture.only'};
  const body={...input,op:'mapbox'};
  const check=async(config:NodeJS.ProcessEnv,setup=mock(),data=body)=>{
    const res=await mileageHandler(config,setup.rpc)(request(data));
    assert.match(res.headers.get('Cache-Control')!,/private, no-store/);
    return res;
  };
  for(const role of ['office','tech','homeowner','other company']){
    assert.equal((await check(publicEnv,mock(role))).status,403);
  }
  assert.equal((await check(publicEnv,mock('owner',true,false))).status,403);
  assert.equal((await check(publicEnv,mock(),{...body,fingerprint:'old'})).status,403);
  assert.equal((await check({...publicEnv,VERCEL_ENV:'production'})).status,404);
  for(const token of ['','sk.fixture.only','pk.secret']){
    assert.equal((await check({...publicEnv,SERVSYNC_MAPBOX_PUBLIC_TOKEN:token})).status,503);
  }
  for(const connected of [true,false]){
    assert.deepEqual(await (await check(publicEnv,mock('owner',connected))).json(),{token:'pk.fixture.only'});
  }
});

test('supplier results require the same owner, authorized service property and exact preview',async()=>{
  for(const rpc of [mock('office').rpc,mock('tech').rpc,mock('owner',true,false).rpc]){
    let called=false;
    const r=await mileageHandler(env,rpc,async()=>{called=true;})(
      request({...input,...{op:'suppliers'}}));
    assert.equal(r.status,403);assert.equal(called,false);
  }
  const {rpc}=mock();
  const handle=mileageHandler(env,rpc,async()=>{throw Error('must reject');});
  for(const query of ['','a','a'.repeat(49),'https://fake.invalid','xxx\n','123',false]){
    assert.equal((await handle(request({...input,...{op:'suppliers',query}}))).status,400);
  }
});
test('supplier choices use only the scoped jobsite and strip extra address, credential and provider fields',async()=>{
  const {rpc}=mock();const names:string[]=[];
  const handle=mileageHandler(env,rpc,async(path,args)=>{
    names.push(path);
    if(path==='/v1/geocode/search'){
      assert.equal(args.text,'18 Sample Lane, Testville, XY 00000');
      return {results:[{result_type:'building',rank:{confidence:1},lon:-87,lat:31}]};
    }
    assert.equal(path,'/v2/places');
    assert.equal(args.filter,'circle:-87,31,25000');
    assert.equal(args.bias,'proximity:-87,31');
    assert.equal(args.limit,'20');
    assert.match(args.categories,/commercial.houseware_and_hardware/);
    assert.match(args.categories,/commercial.trade/);
    assert.equal(args.name,undefined);
    const place=(name:string,lon:number)=>({properties:{name,housenumber:'5',street:'Sample Way',city:'Testville',extra:'omit'},
      geometry:{type:'Point',coordinates:[lon,31]}});
    return {features:[place('Garden',-87.02),place('Sample Hardware',-87.03),place('Sample Hardware',-87.0301),
      place('Wrong side of country',-90),place('',-87.01),place('Bad',200)]};
  });
  const payload={...input,...{op:'suppliers',center:[-89,35],radius:999999,limit:500}};
  const res=await handle(request(payload));
  assert.equal(res.status,200);assert.match(res.headers.get('cache-control')!,/private, no-store/);
  assert.deepEqual(await res.json(),{job:[-87,31],suppliers:[
    {name:'Sample Hardware',point:[-87.03,31],location:'5 Sample Way, Testville'},
    {name:'Garden',point:[-87.02,31],location:'5 Sample Way, Testville'}]});
  assert.deepEqual(names,['/v1/geocode/search','/v2/places']);
  for(let i=1;i<6;i++)assert.equal((await handle(request(payload))).status,200);
  assert.equal((await handle(request(payload))).status,429);
  assert.equal(names.length,12);
});
test('name lookup accepts a matching Geoapify amenity only, never a guessed street match',async()=>{
  const {rpc}=mock();
  const handle=mileageHandler(env,rpc,async(path,args)=>{
    if(path==='/v2/places'){
      assert.equal(args.name,'Test Trade');return {features:[]};
    }
    if(args.type!=='amenity')return {results:[{result_type:'building',rank:{confidence:1},lon:-87,lat:31}]};
    assert.equal(args.text,'Test Trade');assert.equal(args.filter,'circle:-87,31,25000');
    return {results:[
      {name:'Test Trade Road',result_type:'street',lon:-87.01,lat:31},
      {name:'Other',result_type:'amenity',lon:-87.05,lat:31},
      {name:'Test Trade Supply',result_type:'amenity',lon:-87.02,lat:31}]};
  });
  const res=await handle(request({...input,...{op:'suppliers',query:'Test Trade'}}));
  assert.deepEqual(await res.json(),{job:[-87,31],suppliers:[{name:'Test Trade Supply',location:'',point:[-87.02,31]}]});
});
