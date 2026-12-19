import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {cash} from './jobCloseout';
import {mileageRate} from './plannedTravel';
import {drive,geocode,suppliers,type Place,type Drive} from './mapboxPreview';
import type {Point} from './routeView';
import type {createSurface} from './mapboxSurface';

type Props={client:SupabaseClient;draft:string;customer:string;property:string;address:string;base:string;rate:string};
const button='min-h-11 min-w-11 rounded-lg border border-slate-300 bg-white px-2 font-semibold text-blue-800 disabled:opacity-50';
const action='min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white disabled:opacity-50';
const fallback='Close map to use Geoapify or manual mileage. Your planned costs haven’t changed.';

async function authorize({client,draft,customer,property,address}:Omit<Props,'base'|'rate'>,signal:AbortSignal){
  const {data,error}=await client.auth.getSession();
  if(error||!data.session)throw Error('scope');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(address));
  const fingerprint=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const response=await fetch('/api/planned-mileage',{method:'POST',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},signal,
    body:JSON.stringify({draft,customer,property,fingerprint,op:'mapbox'})});
  if(!response.ok)throw Error('scope');
  const {token}=await response.json();
  if(typeof token!=='string'||!token.startsWith('pk.'))throw Error();
  return token;
}

export default function MapboxPlanner({client,draft,customer,property,address,base,rate}:Props){
  const canvas=useRef<HTMLDivElement>(null);
  const surface=useRef<ReturnType<typeof createSurface>>();
  const [job,setJob]=useState<Place>();
  const [chosen,choose]=useState<Place>();
  const [stops,setStops]=useState<Place[]>([]);
  const [nearby,setNearby]=useState<Place[]>();
  const [result,setResult]=useState<(Drive&{start?:Point})>();
  const [error,setError]=useState('');
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState<'search'|'drive'>();
  const active=useRef<AbortController>();
  const fromBase=!!base.trim();
  const mills=mileageRate(rate);
  function reset(){
    active.current?.abort();setBusy(undefined);setResult(undefined);setError('');
  }
  useLayoutEffect(()=>{
    reset();
    if(!base.trim()&&job)setStops(old=>old[0]===job?old:[job,...old.filter(item=>item!==job)]);
    return ()=>active.current?.abort();
  },[base,job]);
  useEffect(()=>{
    const pending=new AbortController();
    const {signal}=pending;
    const opening=setTimeout(()=>fail(),22000);
    const fail=()=>{
      if(signal.aborted)return;
      clearTimeout(opening);pending.abort();active.current?.abort();surface.current?.dispose();surface.current=undefined;
      setFailed(true);
    };
    void (async()=>{
      const token=await authorize({client,draft,customer,property,address},signal);
      if(signal.aborted)return;
      const [point,{createSurface}]=await Promise.all([
        geocode(token,address,signal),import('./mapboxSurface'),
      ]);
      if(signal.aborted||!canvas.current)return;
      const site={name:'Jobsite',point};
      surface.current=createSurface(canvas.current,token,point,choose,()=>{
        clearTimeout(opening);
        if(!signal.aborted){setJob(site);setStops([site]);}
      },fail);
    })().catch(fail);
    return ()=>{clearTimeout(opening);pending.abort();active.current?.abort();surface.current?.dispose();surface.current=undefined;};
  },[client,draft,customer,property,address]);
  useEffect(()=>{if(job)surface.current?.show(stops,nearby??[],result?.start);},[job,stops,nearby,result]);
  useEffect(()=>{if(job)surface.current?.draw(result);},[job,result]);
  function change(next:Place[]){
    reset();choose(undefined);setStops(next);
  }
  function move(i:number,by:number){
    const next=stops.slice();
    [next[i],next[i+by]]=[next[i+by],next[i]];
    change(next);
  }
  async function request(kind:'search'|'drive'){
    if(!job||busy)return;
    const controller=new AbortController();
    const {signal}=controller;
    active.current=controller;setBusy(kind);setError('');
    const timer=setTimeout(()=>{controller.abort();setBusy(undefined);setError('Mapbox timed out. '+fallback);},15000);
    signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    try{
      const token=await authorize({client,draft,customer,property,address},signal);
      if(kind==='search'){
        const items=await suppliers(token,job.point,signal);
        if(signal.aborted)return;
        setNearby(items);surface.current?.nearby(items);
      }else{
        const start=fromBase?await geocode(token,base.trim(),signal):undefined;
        const points=stops.map(p=>p.point);
        const path=start?[start,...points,start]:[...points,job.point];
        const route=await drive(token,path,signal);
        if(!signal.aborted)setResult({...route,start});
      }
    }catch(reason){
      if(!signal.aborted&&reason instanceof Error&&reason.message==='scope'){
        surface.current?.dispose();surface.current=undefined;
        setFailed(true);
      }else if(!signal.aborted)setError((kind==='search'?'Supplier search unavailable. Tap a labeled place instead.':'Couldn’t verify this drive. Check your base and stops.')+ ' '+fallback);
    }finally{clearTimeout(timer);if(!signal.aborted)setBusy(undefined);}
  }
  if(failed)return <p role="status">Mapbox isn’t available for this preview or address. {fallback}</p>;
  const duplicate=chosen&&stops.some(p=>String(p.point)===String(chosen.point));
  return <div className="space-y-2" data-testid="mapbox-trip">
    <strong>Mapbox · Private round trip</strong>
    {!fromBase&&<p>No base set. Add a stop for a round trip from the jobsite.</p>}
    <p className="text-xs">Tap a labeled place, then add it to the trip. Nearby suppliers runs one Mapbox hardware search around the jobsite.</p>
    {!job&&<p role="status">Opening Mapbox…</p>}
    <div ref={canvas} className="h-72 w-full overflow-hidden rounded-lg bg-slate-200" aria-label="Mapbox route preview"/>
    {job&&<>
      {chosen&&<div className="rounded-lg border border-blue-200 bg-white p-2" role="status">
        <div className="break-words font-semibold">{chosen.name}</div>
        <button type="button" className={action} disabled={duplicate||stops.length>=5}
          onClick={()=>change([...stops,chosen])}>{duplicate?'Already on trip':stops.length>=5?'Four stops added':'Add stop'}</button>
        <button type="button" className={button} onClick={()=>choose(undefined)}>Dismiss</button>
      </div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={()=>surface.current?.center()}>Jobsite</button>
        <button type="button" className={button} disabled={!!busy} onClick={()=>nearby?setNearby(undefined):void request('search')}>
          {nearby?'Hide suppliers':busy==='search'?'Searching…':'Nearby suppliers'}</button>
      </div>
      {nearby&&<div className="grid gap-1">
        <strong>Hardware search near jobsite</strong>
        {!nearby.length&&<p>No nearby results. Tap a labeled place on the map.</p>}
        {nearby.map((p,i)=><button type="button" key={i} className={button+' text-left'} onClick={()=>choose(p)}>{String.fromCharCode(65+i)} · {p.name}</button>)}
        <small>© Mapbox and its suppliers. <a className="underline" href="https://www.mapbox.com/legal/tos" target="_blank" rel="noreferrer">Mapbox terms</a></small>
      </div>}
      <strong>{fromBase?'Base → stops → base':'Jobsite → stops → jobsite'}</strong>
      <ol>{stops.map((p,i)=><li key={i} className="flex flex-wrap items-center gap-1 border-t border-slate-200 py-1">
        <span className="mr-auto break-words">{i+1}. {p.name}</span>
        {[-1,1].map(by=><button key={by} type="button" className={button} aria-label={'Move stop '+(i+1)+(by===1?' down':' up')}
          disabled={!stops[i+by]||(!fromBase&&(i===0||i+by===0))} onClick={()=>move(i,by)}>{by===1?'↓':'↑'}</button>)}
        {p!==job&&<button type="button" className={button} aria-label={'Remove stop '+(i+1)} onClick={()=>change(stops.filter(s=>s!==p))}>Remove</button>}
      </li>)}</ol>
      <p className="text-xs">Calculate route sends the ordered stops and any starting address to Mapbox. These miles and costs are preview only. Closing the map discards them.</p>
      <button type="button" className={action} disabled={!!busy||(!fromBase&&stops.length<2)||(fromBase&&base.trim().length<5)}
        onClick={()=>void request('drive')}>{busy==='drive'?'Calculating…':'Calculate route'}</button>
      <div role="status">{error}{result&&<div className="rounded-lg bg-blue-50 p-3 text-blue-950">
        <strong>{result.miles/100} driving miles</strong>
        <p>{mills===null?'Enter cost per mile to see a private cost preview.':'Estimated travel · '+cash(Math.round(result.miles*mills/1000))}</p>
      </div>}</div>
    </>}
  </div>;
}
