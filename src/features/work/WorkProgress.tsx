import { useState } from 'react';
import { formatMoney } from '../../utils/format';
import { outline } from './JobDocument';
import { PricingSheet } from './PricingSheet';

type Item = {id:string; title:string; price:number|null; quantity:number};
function lineLabel(item:Item) {
  return item.title+' · '+(item.price===null ? 'No price' : item.quantity+' × '+formatMoney(item.price));
}
export function WorkProgress({items,busy,first,hourly,complete}: {
  items:Item[];
  first?:boolean;
  hourly?:boolean;
  busy:boolean;
  complete:(id:string)=>Promise<void>;
}) {
  const [selected,setSelected] = useState<Item>();
  if (!items.length) return null;
  return <details className="w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-bold text-blue-800">Work items · {items.length} open</summary>
    <p className="mb-2 text-slate-600">Complete items as you go. Choose completed, priced items separately to review a partial invoice.</p>
    {items.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
      <span className="min-w-0 break-words font-semibold">{lineLabel(item)}</span>
      <button type="button" disabled={busy} className={outline} aria-label={'Mark complete: '+lineLabel(item)}
        onClick={()=>setSelected(item)}>Mark complete</button>
    </div>)}
    {selected && <PricingSheet title="Mark work complete" close={()=>{if (!busy) setSelected(undefined);}}>
      <p className="break-words text-base font-bold">{lineLabel(selected)}</p>
      {first && <p className="my-3">This saves these lines as work items on this job. The original scope and pricing become read-only. Other items stay open.</p>}
      {first && (hourly || items.some(i=>i.price===null)) && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm">
        {hourly && 'Partial invoices use line prices only. Calculated hourly charges are not added. Use a separate priced labor line for labor you want to bill. '}
        {items.some(i=>i.price===null) && 'Unpriced lines won’t be available for partial billing. Add their prices before completing work.'}
      </p>}
      <p>No approval, invoice or payment will be recorded. Nothing will be sent.</p>
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <button type="button" disabled={busy} className={outline} onClick={()=>setSelected(undefined)}>Cancel</button>
        <button type="button" disabled={busy || !items.some(i=>i.id===selected.id)}
          className="min-h-11 rounded-xl bg-blue-700 px-4 font-semibold text-white disabled:opacity-50"
          onClick={async()=>{await complete(selected.id);setSelected(undefined);}}>Confirm completion</button>
      </div>
    </PricingSheet>}
  </details>;
}
