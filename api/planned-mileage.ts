import { mapRequest, mapResult } from '../server/mileageMap.js';
import { createHash } from 'node:crypto';
import { geoReader,roadEstimate,type GeoRead } from '../server/plannedMileage.js';

const sandbox='https://zpzdkoaubyjtsomccxya.supabase.co';
const branch='codex/servsync-job-closeout-save-20261216';
const uuid=(id:unknown):id is string=>typeof id==='string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
const address=(x:unknown):x is string=>typeof x==='string' && x.trim().length>=5 && x.length<=240 && !/\p{Cc}/u.test(x);
const reply=(status:number,body:object)=>Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
}});
type RecordData=Record<string,unknown>;
const obj=(v:unknown):RecordData=>v && typeof v==='object'?v as RecordData:{};
const text=(v:unknown)=>typeof v==='string'?v.trim():'';
type Rpc=(name:string,body:RecordData)=>Promise<unknown>;

async function destination(input:RecordData,rpc:Rpc) {
  const access=obj(await rpc('servsync_owner_job_plan',{p_kind:'draft',p_id:input.draft,p_action:'read'}));
  if(access.kind!=='empty'&&access.kind!=='plan') return;
  const d=obj(obj(await rpc('servsync_get_work_draft',{p_draft_id:input.draft})).draft);
  if(d.id!==input.draft || d.status!=='active' || !uuid(d.contractor_id))return;
  const local=d.subject_type==='local_contact' && !d.homeowner_user_id && !d.home_id;
  const connected=d.subject_type==='connected_homeowner' && !d.local_contact_id && !d.local_home_id;
  if(!local&&!connected)return;
  const property=local?d.local_home_id:d.home_id;
  const customer=local?d.local_contact_id:d.homeowner_user_id;
  if(!uuid(customer)||property!==input.property || customer!==input.customer)return;
  let owner:RecordData;
  if(local){
    owner=obj(await rpc('servsync_get_local_customer_management_detail',{p_local_contact_id:customer}));
    if(owner.id!==customer || owner.contractor_id!==d.contractor_id || owner.archived_at || owner.claimed_at || owner.homeowner_user_id)return;
  }else{
    const connections=await rpc('servsync_contractor_connected_homeowners?select=homeowner_user_id,status,permissions,homes&status=eq.active&homeowner_user_id=eq.'+customer,{});
    if(!Array.isArray(connections) || connections.length!==1)return;
    owner=obj(connections[0]);
    if(owner.homeowner_user_id!==customer||owner.status!=='active')return;
  }
  const homes=Array.isArray(owner.homes)?owner.homes.map(obj).filter(h=>h.id===property):[];
  if(homes.length!==1)return;
  const h=homes[0];
  if(local ? h.contractor_id!==d.contractor_id || h.local_contact_id!==customer || h.home_id || h.archived_at || h.claimed_at
    : (h.share_address??obj(owner.permissions).share_address)!==true)return;
  const street=text(h.address_line1),city=text(h.city),region=[text(h.state),text(h.zip_code)].filter(Boolean).join(' ');
  if(!street||!region||!city)return;
  const site=[street,text(h.address_line2),city+', '+region].filter(Boolean).join('\n');
  if(createHash('sha256').update(site).digest('hex')!==input.fingerprint)return;
  return {site:site.replace(/\n/g,', '),company:d.contractor_id};
}

// Instance-local burst brake. No global quota claim or persistent identifiers.
const recent=new Map<string,number>();
function available(company:string) {
  const now=Date.now();
  for(const [key,until] of recent)if(until<=now)recent.delete(key);
  if(recent.has(company))return false;
  recent.set(company,now+5000);
  return true;
}

export function mileageHandler(env:NodeJS.ProcessEnv,transport:typeof fetch=fetch,provider? : GeoRead) {
  return async (request:Request)=>{
    const url=new URL(request.url);
    if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!==branch||env.VITE_SUPABASE_URL!==sandbox)return reply(404,{error:'disabled'});
    if(request.method!=='POST'||url.search||request.headers.get('origin')!==url.origin||
        request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply(403,{error:'unavailable'});
    const auth=request.headers.get('authorization');
    if(!auth || !/^Bearer [^\s]+$/.test(auth))return reply(401,{error:'unavailable'});
    const key=env.SERVSYNC_GEOAPIFY_API_KEY?.trim(),anon=env.VITE_SUPABASE_ANON_KEY;
    if(!anon)return reply(503,{error:'unconfigured'});
    const invalid=()=>reply(400,{error:'invalid'});
    let input:RecordData;
    try {
      if(!request.body || Number(request.headers.get('content-length'))>3072)return invalid();
      const reader=request.body.getReader(),chunks:Buffer[]=[];
      let size=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>3072){await reader.cancel();return invalid();}
        chunks.push(Buffer.from(value));
      }
      input=obj(JSON.parse(Buffer.concat(chunks).toString()));
    } catch {return invalid();}
    const {base,store,kind}=input;
    const places=input.op==='mapbox';
    if(!places&&!key)return reply(503,{error:'unconfigured'});
    const map=mapRequest(input);
    if(input.op!==undefined && !places && !map)return invalid();
    if(!uuid(input.draft)||!uuid(input.customer)||!uuid(input.property)||(!places && !map && (!address(base)||
       !['none','round','detour'].includes(String(kind))||typeof kind!=='string'||
       (kind==='none'?store!=='':!address(store)))))return invalid();
    const timeout=AbortSignal.timeout(12000);
    const rpc:Rpc=async(name,body)=>{
      const response=await transport(sandbox+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',
        headers:{apikey:anon,Authorization:auth,'Content-Type':'application/json'},cache:'no-store',
        body:JSON.stringify(body),signal:timeout});
      if(!response.ok)throw Error('scope');
      return response.json();
    };
    try {
      const saved=await destination(input,rpc);
      if(!saved)return reply(403,{error:'property'});
      if(places){
        // Only a dedicated browser token can leave this owner-checked Sandbox route.
        const token=env.SERVSYNC_MAPBOX_PUBLIC_TOKEN?.trim();
        return token && /^pk\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
          ?reply(200,{token}):reply(503,{error:'unconfigured'});
      }
      if(!key)return reply(503,{error:'unconfigured'});
      if(map){
        const result=await mapResult(map,saved,provider??geoReader(key),timeout);
        return result ? reply(200,result) : reply(429,{error:'busy'});
      }
      if(typeof base!=='string')return invalid();
      if(!available(saved.company))return reply(429,{error:'busy'});
      const route=await roadEstimate(base.trim(),saved.site,kind==='round'||kind==='detour'?kind:'none',
        text(store),provider??geoReader(key),timeout);
      return reply(200,route);
    }catch{return reply(503,{error:'route'});}
  };
}

export default {fetch:mileageHandler(process.env)};
