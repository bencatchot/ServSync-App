import { ChevronDown } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cash } from './jobCloseout';
import type { TravelInput, plannedTravel } from './plannedTravel';

export function TravelFields({input, change, result, persistent, routing}:{
  input:TravelInput; change:(next:TravelInput)=>void; result:ReturnType<typeof plannedTravel>; persistent:boolean; routing?:ReactNode;
}) {
  const help=useId();
  const control='mt-1 w-full min-h-11 rounded-lg border border-slate-400 bg-white px-2 text-base font-normal';
  const trips=input.mode==='trips';
  const detour=input.store==='detour';
  function field(key:Exclude<keyof TravelInput,'mode'|'store'>,label:string) {
    return <label className="min-w-0 text-sm font-semibold">{label}
      <input className={control} type="text" autoComplete="off" aria-describedby={help}
        inputMode={key==='visits'||key==='stops'?'numeric':'decimal'} value={input[key]}
        onChange={e=>change({...input,[key]:e.target.value})}/>
    </label>;
  }
  return <fieldset className="min-w-0 space-y-2 border-t border-slate-200 pt-2">
    <legend className="pr-2 text-sm font-bold">Planned mileage · Optional</legend>
    {!persistent && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-950">
      Preview only. Mileage isn’t saved and clears when you leave this job or refresh.
    </p>}
    {routing}
    <div className="grid grid-cols-2 items-end gap-2">
      <label className="min-w-0 text-sm font-semibold">Enter miles
        <span className="relative block"><select className={control+' appearance-none pr-7'} value={input.mode} onChange={e=>change({...input,mode:e.target.value as TravelInput['mode']})}>
          <option value="total">Total miles</option><option value="trips">By trip</option>
        </select><ChevronDown aria-hidden size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"/></span>
      </label>
      {field('rate','Cost per mile ($)')}
      {trips ? <>
        <p className="col-span-2 text-xs text-slate-600">Base to jobsite and back. Enter both directions together for one visit. This replaces total miles.</p>
        {field('round','Miles per visit')}{field('visits','Visits')}
        <label className="col-span-2 text-sm font-semibold">Hardware store
          <span className="relative block"><select className={control+' appearance-none pr-7'} value={input.store}
            onChange={e=>change({...input,store:e.target.value as TravelInput['store'],storeMiles:'',stops:'1'})}>
            <option value="none">No extra trip</option><option value="round">Separate round trip</option>
            <option value="detour">Detour during a visit</option>
          </select><ChevronDown aria-hidden size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"/></span>
        </label>
        {input.store!=='none' && <>
          <p className="col-span-2 text-xs text-slate-600">{detour
            ? 'Enter only the extra miles beyond the normal route for each affected visit.'
            : 'Enter the full round trip for each separate store run. Exclude miles already in your visits.'}</p>
          {field('storeMiles',detour?'Extra miles per visit':'Miles per store run')}
          {field('stops',detour?'Visits with detour':'Store runs')}
        </>}
      </> : <div className="col-span-2 grid">{field('total','Total miles for this job')}</div>}
    </div>
    <p id={help} className={result.issue?'text-sm font-medium text-amber-900':'text-xs text-slate-600'}>
      {result.issue || 'Use your own travel cost. Mileage stays off the customer price and expense ledger.'}
    </p>
    <p aria-live="polite" className="flex flex-wrap justify-between gap-2 text-sm">
      <span>Planned travel{result.distance!==null && result.distance<=99999999 ? ' · '+result.distance/100+' mi':''}</span>
      <strong>{result.entered?cash(result.trip):'Not entered'}</strong>
    </p>
  </fieldset>;
}
