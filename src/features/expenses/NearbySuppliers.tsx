import { useState } from 'react';
import type { Search, Supplier } from './useNearbySuppliers';

export function NearbySuppliers({search,find,add,selected,full}:{
  search:Search;find:(term:string)=>void;add:(item:Supplier)=>void;
  selected:(item:Supplier)=>boolean;full:boolean;
}){
  const [name,setName]=useState('');
  const [expanded,setExpanded]=useState(false);
  const {items,term,status}=search;
  const valid=name.trim().length>=2 && /^[\p{L}\p{N} .&'’()-]+$/u.test(name) && /\p{L}/u.test(name);
  const submit=()=>{if(valid){setExpanded(false);find(name.trim());}};
  const link='min-h-11 font-semibold text-blue-800 underline underline-offset-2';
  return <section aria-label="Nearby suppliers" className="rounded-xl border border-slate-200 bg-white px-3 text-slate-900">
    <div className="pb-1 pt-2">
      <h5 className="font-bold">{term?'Name matches':'Nearby suppliers'}</h5>
    </div>
    <p role="status" className="text-xs text-slate-600">
      {status==='loading'?'Looking near the jobsite…':status==='error'?'Search unavailable. You can still drop a pin.':
        !items.length?'No matches within 15.5 mi of the jobsite. Try another name or drop a pin.':
          full?'Four extra stops added. Remove one to add another.':'Within 15.5 mi of the jobsite. Tap a store to add it.'}
    </p>
    {items.slice(0,expanded?6:3).map((item,i)=>{
      const added=selected(item);
      return <button type="button" key={String(item.point)} disabled={added||full} onClick={()=>add(item)}
        aria-label={(added?'Added ':'Add ')+item.name+(item.location?', '+item.location:'')}
        className="mt-1 flex min-h-12 w-full items-center gap-2 border-t border-slate-100 py-1 text-left hover:bg-blue-50 disabled:text-slate-500">
        <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-950">S{i+1}</span>
        <span className="min-w-0 grow break-words"><strong>{item.name}</strong>
          {item.location&&<span className="block text-xs text-slate-600">{item.location}</span>}</span>
        <span className="shrink-0 whitespace-nowrap font-semibold text-blue-800">{added?'Added':full?'':'+ Add'}</span>
      </button>;
    })}
    {items.length>3&&<button type="button" className={link} aria-expanded={expanded}
      onClick={()=>setExpanded(!expanded)}>{expanded?'Show fewer':'Show '+(items.length-3)+' more'}</button>}
    <details className="border-t border-slate-100">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-blue-800">Find by name…</summary>
      <p className="pb-2 text-xs">Search sends the business name to Geoapify. Use public names only.</p>
      <div className="flex gap-2 pb-2">
        <input type="search" aria-label="Supplier name" autoComplete="off" maxLength={48} value={name}
          className="min-h-11 min-w-0 grow rounded-lg border border-slate-400 px-2 text-base"
          onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();submit();}}}/>
        <button type="button" disabled={!valid} onClick={submit} className="min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white disabled:opacity-50">Search</button>
      </div>
    </details>
    {(term||status==='error')&&<button type="button" className={link} onClick={()=>{setName('');find('');setExpanded(false);}}>
      {term?'Back to nearby suppliers':'Retry nearby suppliers'}</button>}
  </section>;
}
