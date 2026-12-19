import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scope } from './ledger';
import { mileageRate } from './plannedTravel';

export type Defaults = { revision:number; base:string|null; rateMills:number|null };
export function TravelDefaults({client,scope,onChange,disabled,route}:{
  route?:{base:string;rate:string};
  client:SupabaseClient; scope:Scope; onChange:(settings:Defaults|null)=>void; disabled:boolean;
}){
  const [settings,setSettings]=useState<Defaults>();
  const [base,setBase]=useState('');
  const [rate,setRate]=useState('');
  const [status,setStatus]=useState('');
  const [editing,setEditing]=useState(false);
  const [busy,setBusy]=useState(false);
  const seq=useRef(0);
  const {kind,id}=scope;
  async function sync(action:'save'|'read'|'clear',values={base,rate}){
    const save=action==='save';
    const mills=mileageRate(values.rate);
    if(save && (values.base.trim().length<5 || mills===null)){
      setStatus('Enter a starting address and a cost per mile from $0 to $999.999.');return;
    }
    const request=++seq.current;
    setBusy(true);setStatus('');
    try{
      const {error,data}=await client.rpc('servsync_owner_travel_defaults',{
        p_kind:kind,p_id:id,p_action:action,...(action!=='read'&&{p_revision:settings?.revision}),
        ...(save&&{p_base:values.base.trim(),p_rate_mills:mills}),
      });
      if(seq.current!==request)return;
      if(action==='read' && (error?.code==='PGRST202' || data?.kind==='unavailable')){
        setSettings(undefined);onChange(null);return;
      }
      if(data?.kind==='conflict'){
        setEditing(false);setBase('');setRate('');setStatus('Defaults changed elsewhere. Reload defaults before editing.');setSettings(undefined);onChange(null);return;
      }
      if(error||data?.kind!=='defaults'||!Number.isInteger(data.revision)||
         !(data.base===null && data.rateMills===null || typeof data.base==='string' && Number.isInteger(data.rateMills) &&
         data.rateMills>=0 && data.rateMills<=999999)) throw Error();
      const next={revision:data.revision,base:data.base,rateMills:data.rateMills};
      setSettings(next);onChange(next);setEditing(false);setBase('');setRate('');
      if(action!=='read')setStatus(save?'Private defaults saved. Saved plans are unchanged.':'Defaults cleared. Saved plans are unchanged.');
    }catch{
      if(seq.current!==request)return;
      setSettings(undefined);setEditing(false);setBase('');setRate('');onChange(null);
      setStatus(action==='read'?'Defaults unavailable. Manual mileage still works.':'Change not confirmed. Reload defaults to check.');
    }finally{if(seq.current===request)setBusy(false);}
  }
  useEffect(()=>{
    // Only mounted within an authorized saved workspace. Never persist values on the device.
    const marker=seq;
    void sync('read');
    return ()=>{marker.current++;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[client,kind,id]);
  if(!settings&&!status)return null;
  const field='mt-1 block min-h-11 w-full rounded-lg border border-slate-400 bg-white px-2 text-base font-normal';
  const button='min-h-11 font-semibold text-blue-800 underline';
  return <fieldset className="min-w-0 rounded-lg bg-slate-50 px-3 text-sm" disabled={busy||disabled}>
    <legend className="sr-only">Private mileage defaults</legend>
    {!editing && settings && route && !settings.base ?
      <button className={button} type="button" onClick={()=>void sync('save',route)}>Save this start and rate as my defaults</button> :
      !editing && settings && <div className="flex flex-wrap items-center justify-between gap-x-3">
      <span>{settings.rateMills===null?'Private to this owner':'Default · $'+settings.rateMills/1000+'/mi'}</span>
      <button type="button" className={button} onClick={()=>{
        setBase(settings.base??'');setRate(settings.rateMills===null?'':String(settings.rateMills/1000));
        setStatus('');setEditing(true);
      }}>{settings.base?'Edit mileage defaults':'Set mileage defaults'}</button>
    </div>}
    {editing && settings && <div className="space-y-2 pt-2">
      <strong>Private mileage defaults</strong>
      <p>For your new plans in this business. Saved estimates stay as they are. When Mileage is open, Geoapify recalculates the route with your starting address.</p>
      <label className="block font-semibold">Default starting address
        <input autoComplete="off" spellCheck={false} className={field} maxLength={240} placeholder="Street, city, state and ZIP" value={base} onChange={e=>setBase(e.target.value)}/>
      </label>
      <label className="block font-semibold">Default cost per mile ($)
        <input autoComplete="off" className={field} inputMode="decimal" value={rate} onChange={e=>setRate(e.target.value)}/>
      </label>
      <div className="flex flex-wrap gap-x-4">
        <button type="button" className={button} onClick={()=>void sync('save')}>Save defaults</button>
        <button type="button" className="min-h-11" onClick={()=>{setEditing(false);setBase('');setRate('');setStatus('');}}>Cancel</button>
        {settings.base && <button type="button" className="min-h-11 text-red-800 underline" onClick={()=>void sync('clear')}>Clear defaults</button>}
      </div>
    </div>}
    <p role="status">{busy?'Checking defaults…':status}</p>
    {!busy&&!settings && <button type="button" className={button} onClick={()=>void sync('read')}>Reload defaults</button>}
  </fieldset>;
}
