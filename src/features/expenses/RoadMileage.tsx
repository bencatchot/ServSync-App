import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RouteMap } from './RouteMap';
import type { TravelInput } from './plannedTravel';

export type RouteProperty = {
  customer:string; property:string; resolve:()=>Promise<{serviceAddress:string}>;
};

type Miles={round:number;storeMiles:number};
const valid=(x:unknown):x is number=>Number.isSafeInteger(x) && Number(x)>=0 && Number(x)<=99999999;
const fallback='Enter the miles manually below.';
const units=(n:number)=>String(n/100);
const field='mt-1 block w-full min-h-11 rounded-lg border border-slate-400 bg-white px-2 text-base font-normal';

export function RoadMileage({client,draft,site,input,change,saving,defaultBase,startOpen,active}:{
  startOpen:boolean; active:boolean;
  defaultBase:string; client:SupabaseClient; draft:string; site:RouteProperty; input:TravelInput; change:(next:TravelInput)=>void; saving:boolean;
}) {
  const noticeId=useId();
  const disclosure=useRef<HTMLDetailsElement>(null);
  // Back dismisses the map, but keep private typed overrides while switching cost panels.
  useLayoutEffect(()=>{
    if(disclosure.current)disclosure.current.open=active && startOpen;
  },[active,startOpen]);
  const [override,setBase]=useState<string>();
  const base=override??defaultBase;
  const [store,setStore]=useState('');
  const [address,setAddress]=useState<string>();
  const [mapOpen,setMapOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [result,setResult]=useState<Miles>();
  const current=useRef<AbortController>();
  const kind=input.mode==='total'?'none':input.store;
  const count=input.mode==='total'?1:Number(input.visits);
  const stops=kind==='none'?0:Number(input.stops);
  const validCounts=Number.isInteger(count)&& count>=1 && count<=999 && (kind==='none'||Number.isInteger(stops)
    && stops>0 && stops<=999 && (kind!=='detour'||stops<=count));
  const total=result ? result.round*count+result.storeMiles*stops : null;
  const generation=useRef(0);
  function reset(){
    current.current?.abort();
    setResult(undefined);setMessage('');setBusy(false);
  }
  useLayoutEffect(()=>{
    reset();
    return ()=>current.current?.abort();
  },[base,store,input,saving]);
  useLayoutEffect(()=>()=>{generation.current++;},[]);
  async function reveal(open:boolean){
    const id=++generation.current;
    reset();setAddress(undefined);setMapOpen(false);
    if(!active)return;
    if(!open){setBase(undefined);setStore('');return;}
    const value=await site.resolve().catch(()=>null);
    if(generation.current===id)setAddress(value?.serviceAddress||'');
  }
  async function calculate(){
    if(!address||busy||saving||!validCounts)return;
    reset();
    const operation=new AbortController();
    current.current=operation;
    setBusy(true);
    const timeout=setTimeout(()=>{if(current.current===operation){
      operation.abort();setBusy(false);setMessage('Routing timed out. '+fallback);
    }},16000);
    try{
      const {data,error}=await client.auth.getSession();
      const token=data.session?.access_token;
      if(error||!token)throw Error();
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(address));
      const fingerprint=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
      if(operation.signal.aborted)return;
      const response=await fetch('/api/planned-mileage',{method:'POST',signal:operation.signal,redirect:'error',
        cache:'no-store',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({draft,customer:site.customer,property:site.property,fingerprint,
          base:base.trim(),kind,store:kind==='none'?'':store.trim()})});
      const value=await response.json();
      if(operation.signal.aborted)return;
      if(!response.ok){
        setMessage((value?.error==='unconfigured'?'Road mileage isn’t connected in this preview.':
          response.status===403?'Check that the saved service address is still available.':
          response.status===429?'Wait a few seconds before trying again.':'Couldn’t verify the route. Check the addresses.')+' '+fallback);
        return;
      }
      if(!valid(value?.round)||!value.round||!valid(value.storeMiles)||(kind==='none'&&value.storeMiles!==0)
        ||!valid(value.round*count+value.storeMiles*stops))throw Error();
      setResult({round:value.round,storeMiles:value.storeMiles});
    }catch{if(!operation.signal.aborted)setMessage('Road mileage unavailable. '+fallback);}
    finally{clearTimeout(timeout);if(!operation.signal.aborted)setBusy(false);}
  }
  return <details ref={disclosure} className="rounded-lg border border-slate-200 px-3 text-sm" onToggle={e=>void reveal(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-blue-800">Map &amp; driving directions</summary>
    <div className="space-y-3 pb-3">
      <p className="whitespace-pre-line break-words"><strong>Service address</strong>{'\n'}{address===undefined?'Checking…':address||'No shared street address. '+fallback}</p>
      {active && address && <>
        <label className="block font-semibold">Private base address
          <input autoComplete="off" maxLength={240} spellCheck={false} className={field} value={base}
            placeholder="Street, city, state and ZIP" onChange={e=>setBase(e.target.value)}/>
        </label>
        <RouteMap client={client} draft={draft} customer={site.customer} property={site.property}
          address={address} base={base} input={input} change={change}
          open={mapOpen} toggle={open=>{reset();setMapOpen(open);}}/>
        {!mapOpen && <>
        {kind!=='none' && <label className="block font-semibold">Hardware store address
          <input autoComplete="off" maxLength={240} spellCheck={false} className={field} value={store}
            placeholder="Street, city, state and ZIP" onChange={e=>setStore(e.target.value)}/>
        </label>}
        <p>{kind==='round'?'Separate runs go from the job to the store and back.':kind==='detour'
          ?'Detours stop at the store on the way to the job. Only the extra miles count.'
          :input.mode==='total'?'One round trip from your base. Choose By trip for repeat visits or a store stop.':'Each visit goes from your base to the job and back.'}</p>
        <p id={noticeId} className="rounded-lg bg-slate-50 p-2 text-sm text-slate-800">
          <strong>Sandbox · Use fictional addresses only.</strong>{' '}
          Calculate mileage sends {kind==='none'?'your base and service addresses':'your base, service and hardware store addresses'} to Geoapify for driving directions.
          Your plan saves miles only when you apply and save them. A different base or store here applies only to this calculation.
        </p>
        {!validCounts && <p>Check the visit and store counts below before calculating.</p>}
        <button type="button" className="min-h-11 rounded-lg border border-blue-700 px-3 font-semibold text-blue-800 disabled:opacity-60"
          aria-describedby={noticeId} disabled={!validCounts||busy||base.trim().length<5||(kind!=='none'&&store.trim().length<5)}
          onClick={()=>void calculate()}>{busy?'Calculating…':'Calculate mileage'}</button>
        </>}
      </>}
      {!mapOpen&&<div className={result?'rounded-lg bg-blue-50 p-3 text-blue-950':''}>
        <div role="status">{message}
          {result && total!==null && <>
            <p>{count} × {units(result.round)} mi round trip{kind!=='none'? ' + '+stops+' × '+units(result.storeMiles)+(kind==='round'?' mi store run':' mi extra'):''}</p>
            <p className="font-semibold">{units(total)} miles estimated</p>
          </>}
        </div>
        <p className="mt-1 text-xs leading-5 text-slate-700">
          Powered by <a className="font-medium underline" href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a>{' · '}
          <span className="inline-block">© <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></span>
        </p>
        {result && total!==null && <button type="button" className="mt-2 min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white"
          onClick={()=>change(input.mode==='total'?{...input,total:units(total)}:{...input,round:units(result.round),
            storeMiles:kind==='none'?'':units(result.storeMiles)})}>Use these miles</button>}
      </div>}
    </div>
  </details>;
}
