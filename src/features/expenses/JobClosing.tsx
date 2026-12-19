import { ReceiptText } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cash, recordedJobResults, type JobPlanContext } from './jobCloseout';

export type CloseAction = {
  title:string;
  busy:boolean;
  warning?:string;
  confirm:()=>Promise<void>;
};
export function RecordedResults({result,expense}: {expense?:(add:boolean)=>void;result:ReturnType<typeof recordedJobResults>}) {
  const {basis,quote,costs,issued,billed,collected,collectedWithoutTax} = result;
  function figure(label:string, value:number|null, highlight=false) {
    return <div className={`flex flex-wrap justify-between gap-x-2 ${highlight ? 'border-t border-blue-200 pt-2 font-bold text-blue-950' : ''}`}>
      <dt>{label}</dt><dd className="ml-auto font-semibold tabular-nums">{cash(value)}</dd>
    </div>;
  }
  const {showPrice} = result;
  const Billing=expense?'details':'div';
  const Heading=expense?'summary':'h4';
  return <section className="space-y-2 text-sm text-slate-900">
    <div className={expense?'space-y-2 rounded-xl border border-slate-200 p-3':'space-y-2 rounded-xl bg-blue-50 p-3'}>
      {expense && <div className="flex flex-wrap items-center justify-between gap-x-2">
        <button type="button" aria-label="Review recorded expenses" className="flex min-h-11 items-center gap-2 text-base font-bold text-blue-800 hover:underline" onClick={()=>expense(false)}>
          <ReceiptText size={20} aria-hidden/> View expenses
        </button>
        <button type="button" aria-label="Record another job expense" className="min-h-11 rounded-lg border border-blue-700 px-3 font-semibold text-blue-800" onClick={()=>expense(true)}>+ Add expense</button>
      </div>}
      <dl className="space-y-2">
        {showPrice && !expense && figure(basis+' before tax',quote)}
        {figure('Recorded expenses',costs)}
        {showPrice && figure(basis+' less recorded costs',result.priceLessCosts,true)}
      </dl>
      <p className="text-xs text-slate-700">
        {costs===0 && 'No costs recorded yet. '}
        {!expense && showPrice && quote===null && 'Working price unavailable. A fully priced scope or estimate is needed. '}
        {expense?'Recorded costs are separate from the plan. This comparison excludes missing expenses and overhead.':'Provisional only. Missing expenses, labor and overhead can reduce profit.'}
      </p>
    </div>
    <Billing className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
      <Heading className={expense?'cursor-pointer py-1.5 font-semibold':'font-bold'}>Billing and collections to date</Heading>
      {!issued && <p>{result.billingUnavailable ? 'Invoice status unconfirmed.' : 'No invoice issued.'}</p>}
      <dl className="space-y-1">
        {issued && figure('Invoiced before tax',billed)}
        {issued && figure('Invoiced less recorded costs',result.billedLessCosts)}
        {figure('Collected incl. tax',collected)}
        {figure('Collections less recorded costs',result.collectedLessCosts)}
      </dl>
      <p className="text-xs text-slate-700">
        {result.unsent && 'Unsent invoices are excluded. '}{result.unpaid && 'Payment outstanding. '}
        {collected===null ? 'Collections are unconfirmed.' : collectedWithoutTax===null && 'Tax cannot be separated from collections.'}
      </p>
    </Billing>
  </section>;
}

type PrivateReview = {
  row:JobPlanContext;
  read:()=>Promise<number|null>;
  editor:(close:()=>void, saved:()=>void, pending:(busy:boolean)=>void)=>ReactNode;
  refresh:()=>void;
};

// One native dialog. Switch its contents instead of stacking a second focus trap.
export function JobClosing({action,review}: {action:CloseAction; review?:PrivateReview}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [view,setView] = useState<'closed'|'review'|'expense'>('closed');
  const [costs,setCosts] = useState<number|null>();
  const [saved,setSaved] = useState(false);
  const [busy,setBusy] = useState(false);
  const request = useRef(0);
  const owner = Boolean(review);
  useEffect(()=>()=>{ request.current++; },[owner]);
  useEffect(()=>{
    if (view==='review') heading.current?.focus();
    if (view==='expense') dialog.current?.focus();
    dialog.current?.scrollTo(0,0);
  },[view]);
  function inspect() {
    const attempt = ++request.current;
    setView('review');
    setCosts(undefined);
    if (review) void review.read().catch(()=>null).then(value=>{
      if (request.current===attempt) setCosts(value);
    });
  }
  const pending = busy || action.busy;
  return <>
    <button type="button" ref={trigger} disabled={pending} aria-haspopup="dialog"
      className="min-h-11 rounded-xl bg-[#223D67] px-4 py-2 text-sm font-bold text-white shadow-sm disabled:opacity-50"
      onClick={()=>{ setSaved(false); inspect(); dialog.current?.showModal(); }}>Close job</button>
    <dialog ref={dialog} aria-label={view==='expense'?'Private expenses':'Review job before closing'}
      tabIndex={-1} className="m-auto max-h-[88dvh] w-[min(94vw,29rem)] overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 text-slate-900 backdrop:bg-slate-950/40"
      onClose={e=>{ if (e.target!==e.currentTarget) return; request.current++; setView('closed'); trigger.current?.focus({preventScroll:true}); }}
      onCancel={e=>{ if (pending || view==='expense') e.preventDefault(); if (!pending && view==='expense') inspect(); }}>
      {view==='expense' && review ? <div className="ex-embedded">{review.editor(()=>{if (!pending) inspect();},()=>{
        setSaved(true); review.refresh(); inspect();
      },setBusy)}</div> : view==='review' && <div className="space-y-3 text-sm">
        <h3 ref={heading} tabIndex={-1} className="break-words text-lg font-bold outline-none">Close {action.title || 'this job'}?</h3>
        <p>Mark work complete. No invoice will be created or sent. Payments stay unchanged.</p>
        {action.warning && <p className="rounded-lg bg-amber-50 p-2 text-amber-950">{action.warning}</p>}
        {saved && <p role="status" className="font-semibold text-emerald-800">Expense saved to this job.</p>}
        {review && (costs===undefined ? <p role="status">Checking recorded costs…</p> : costs===null ?
          <p role="status">Costs unavailable. <button type="button" onClick={inspect} className="underline">Retry</button></p> :
          <>
            <RecordedResults result={recordedJobResults(review.row,costs)}/>
            <button type="button" className="min-h-11 w-full rounded-xl border border-blue-600 font-bold text-blue-700" onClick={()=>setView('expense')}>Add expense</button>
          </>)}
        <div className="flex justify-between gap-2 border-t pt-3">
          <button type="button" className="min-h-11 px-3 font-bold" disabled={pending} onClick={()=>dialog.current?.close()}>Cancel</button>
          <button type="button" className="min-h-11 rounded-xl bg-blue-700 px-4 font-bold text-white disabled:opacity-50"
            disabled={pending || Boolean(review && costs===undefined)} onClick={async()=>{
              if (pending) return;
              setBusy(true);
              try { await action.confirm(); } finally { setBusy(false); dialog.current?.close(); }
            }}>{pending?'Closing…':'Confirm close'}</button>
        </div>
      </div>}
    </dialog>
  </>;
}
