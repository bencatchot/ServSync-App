import { createPortal } from 'react-dom';
import { JobActionTarget } from '../work/jobActionTarget';
import { cash } from './jobCloseout';
import { JobClosing, type CloseAction } from './JobClosing';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ChevronDown, LockKeyhole, Plus } from 'lucide-react';
import type { JobPlanContext } from './JobCloseoutPreview';
import { JobCloseoutPreview } from './JobCloseoutPreview';
import { ExpensePanel } from './ExpensePanel';
import { expenseRpc, type ExpenseTech } from './durableGateway';
import type { ExpenseGateway, LedgerView, Scope } from './ledger';
import { submissionRecovery, type SubmissionRecovery } from './submissionRecovery';
import './review.css';

type OpenState = LedgerView | {kind:'loading'} | {kind:'error'};
type DrawerProps = {client:SupabaseClient;scope:Scope;recoveryKey:string;recoveryAliases?:readonly string[];startAdding?:boolean;onRecorded?:()=>void};
function OpenExpenseDrawer({client,scope,close,recoveryKey,recoveryAliases,startAdding,onRecorded,reviewPending}:DrawerProps & {close?:()=>void;reviewPending?:(busy:boolean)=>void}) {
  const links = recoveryAliases?.join('|') ?? '';
  const [recovery,setRecovery]=useState<SubmissionRecovery>();
  const remote=useMemo(()=>expenseRpc(client,{kind:scope.kind,id:scope.id}),[client,scope.kind,scope.id]);
  const [view,setView]=useState<OpenState>({kind:'loading'});
  const [confirmedSave,setConfirmedSave]=useState(false);
  const [techs,setTechs]=useState<ExpenseTech[]|null>(null);
  const [more,setMore]=useState(false);
  const [assignmentError,setAssignmentError]=useState(false);
  const [savingTech,setSavingTech]=useState(false);
  const [assignmentsOpen,setAssignmentsOpen]=useState(false);
  useEffect(()=>{
    let live=true;
    void remote.read().then(async v=>{
      if(!live) return;
      if (v.kind !== 'unavailable') {
        const pending = await submissionRecovery(recoveryKey, localStorage, {kind:scope.kind,id:scope.id},
          v.kind === 'manage' ? v.aliases ?? links.split('|') : []);
        if (!live) return;
        setRecovery(pending);
      }
      setView(v);setMore(v.kind==='manage'&&v.entries.length===25);
    }).catch(()=>{if(live) setView({kind:'error'});});
    return ()=>{live=false;};
  },[remote,recoveryKey,links,scope.kind,scope.id]);
  async function sync() {
    try {
      const v=await remote.read();
      setView(v);setMore(v.kind==='manage'&&v.entries.length===25);
    } catch { setView({kind:'error'}); }
  }
  async function loadMore() {
    if(view.kind!=='manage'||!view.entries.length) return;
    const next=await remote.read(view.entries[view.entries.length-1]);
    if(next.kind!=='manage') {setView(next);setMore(false);return;}
    const existing=new Set(view.entries.map(e=>e.id));
    setView({...next,entries:[...view.entries,...next.entries.filter(e=>!existing.has(e.id))]});
    setMore(next.entries.length===25);
  }
  async function openAssignments() {
    setAssignmentsOpen(true);setAssignmentError(false);
    try {setTechs(await remote.techs());} catch {setAssignmentError(true);}
  }
  async function changeAssignment(tech:ExpenseTech) {
    if(savingTech) return;
    setSavingTech(true);setAssignmentError(false);
    try {
      await remote.assign(tech.id,!tech.assigned);
      setTechs(await remote.techs());
    } catch {setAssignmentError(true);} finally {setSavingTech(false);}
  }
  if(view.kind==='loading'||view.kind==='error') return <aside className="ex-card"><p role="status">{view.kind==='loading'?'Loading private expenses…':confirmedSave?'Expense recorded. The list could not reload. Retry loading to see it.':'Private expenses aren’t available right now.'}</p>{view.kind==='error' && <button type="button" onClick={()=>void sync()}>Retry loading</button>}{close && <button type="button" onClick={close}>Close</button>}</aside>;
  const ledger:LedgerView=view.kind==='manage'&&more ? {...view,loadMore}:view;
  const gateway:ExpenseGateway={
    read:()=>ledger,receipt:(_scope,id)=>remote.receipt(id),
    submit:async(_scope,input)=>{
      setConfirmedSave(false);
      reviewPending?.(true);
      try {
        await remote.submit(input);
        setConfirmedSave(true);
        onRecorded?.();
        if (!reviewPending) await sync();
      } finally { reviewPending?.(false); }
    },
    void:async(_scope,id)=>{await remote.void(id);await sync();}
  };
  return <div className="space-y-3">
    <ExpensePanel gateway={gateway} scope={scope} recovery={recovery} startAdding={startAdding} returnToReview={reviewPending ? close : undefined}/>
    <div className="ex-actions">
      {close && <button type="button" onClick={close}>{reviewPending?'Back to review':'Close expenses'}</button>}
      {!reviewPending && scope.kind==='job' && view.kind==='manage' && !assignmentsOpen && <button type="button" onClick={()=>void openAssignments()}>Field-tech assignment (optional)</button>}
    </div>
    {!reviewPending && scope.kind==='job' && view.kind==='manage' && assignmentsOpen && <fieldset className="ex-card">
      <legend>Who can record expenses on this job?</legend>
      <p>Optional. You can always record expenses yourself. Assigned techs don’t see totals or receipts.</p>
      {assignmentError && <p role="alert">Assignments could not be loaded or confirmed. <button type="button" onClick={()=>void openAssignments()}>Retry</button></p>}
      {!techs && !assignmentError && <p role="status">Loading technicians…</p>}
      {techs?.length===0 && <p>No active field technicians. No assignment is needed.</p>}
      {techs?.map(tech=><label key={tech.id} className="flex gap-2 py-1"><input type="checkbox" checked={tech.assigned} disabled={savingTech} onChange={()=>void changeAssignment(tech)}/>{tech.name}</label>)}
    </fieldset>}
  </div>;
}

export function DurableExpenseDrawer({overview,closeout,closing,...props}:DrawerProps & {overview?:boolean;closing?:CloseAction;closeout?:JobPlanContext}) {
  const [open,setOpen]=useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (overview) return <PricingExpenseAction {...props} closeout={closeout} closing={closing} requireManaged />;
  return <div className="ex-embedded">
    {open ? <OpenExpenseDrawer {...props} close={()=>{
      setOpen(false);
      requestAnimationFrame(()=>trigger.current?.focus());
    }} /> : <button ref={trigger} type="button" onClick={()=>setOpen(true)}>
      <LockKeyhole size={16}/> Private expenses
    </button>}
  </div>;
}

// A modal keeps the pricing editor mounted and its scroll position intact.
export function PricingExpenseAction({closeout,closing,requireManaged,...props}: DrawerProps & {
  closeout?:JobPlanContext; closing?:CloseAction; requireManaged?:boolean;
}) {
  const [ledger,setLedger] = useState<{costs:number; count:string}>();
  const [inspectPlan,setInspectPlan] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const [revision,refresh] = useState(0);
  const [planBusy,setPlanBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [saved,setSaved] = useState(false);
  const [adding,setAdding] = useState(false);
  const history = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const {client,scope} = props;
  useEffect(() => {
    if (open) return;
    let live = true;
    // Keep the same trigger mounted while refreshing so dialog focus returns to it.
    void expenseRpc(client,{kind:scope.kind,id:scope.id}).read().then(view => {
      if (!live) return;
      setLedger(view.kind === 'manage' ? {
        count:view.entries.length === 25 ? '25+' : String(view.entries.length),
        costs:view.costsCents,
      } : undefined);
    }).catch(() => { if (live) setLedger(undefined); });
    return () => { live = false; };
  }, [client,scope.kind,scope.id,open,revision]);
  function show(add:boolean) {
    setAdding(add);
    setSaved(false);
    setOpen(true);
    dialog.current?.showModal();
  }
  const target = useContext(JobActionTarget);
  const jobActions = <>
    <div className="col-span-full flex flex-wrap items-center gap-x-3">
      <button type="button" aria-haspopup="dialog" aria-label="View job expenses" ref={history}
        className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-700 underline underline-offset-2"
        onClick={()=>show(false)}>
        <LockKeyhole size={14} aria-hidden/> View job expenses{ledger && ' (' + ledger.count + ')'}
      </button>
    </div>
    {(closeout && ledger || closing) && <div className="col-span-full flex w-full min-w-0 flex-wrap items-stretch gap-2">
      {closeout && ledger && <button type="button" aria-expanded={expanded}
        onClick={()=>{setInspectPlan(true); setExpanded(!expanded);}}
        className="flex min-h-12 min-w-0 flex-1 basis-44 items-center justify-between gap-1 rounded-xl border border-teal-600 bg-teal-50 px-3 py-2 text-left text-sm text-teal-950 hover:bg-teal-100">
        <span><strong className="block">Job costs &amp; profit</strong>
          <span className="block text-xs">{cash(ledger.costs)} expenses · Owner only</span>
        </span>
        <ChevronDown aria-hidden="true" size={17} className={expanded?'rotate-180':''}/>
      </button>}
      {closing && <JobClosing action={{...closing,busy:closing.busy || planBusy}} review={closeout ? {
        row:closeout,
        read:async()=>{
          const result = await expenseRpc(client,scope).read();
          return result.kind==='manage' ? result.costsCents : null;
        },
        editor:(close,recorded,pending)=><OpenExpenseDrawer {...props} startAdding close={close} onRecorded={recorded} reviewPending={pending}/>,
        refresh:()=>refresh(n=>n+1),
      } : undefined}/>}
    </div>}
    {closeout && ledger && inspectPlan && <div className="col-span-full w-full min-w-0" hidden={!expanded}>
      <JobCloseoutPreview row={closeout} recordedCosts={ledger.costs} client={client} scope={scope} setBusy={setPlanBusy}/>
    </div>}
  </>;
  return <>
    {(!requireManaged || ledger) && <button ref={trigger} type="button" aria-haspopup="dialog" aria-description="Private job expense. Never added to customer prices."
      className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg bg-[#223D67] px-1 text-sm font-semibold text-white shadow-sm hover:bg-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 sm:px-3"
      onClick={() => show(true)}>
      <Plus size={16} aria-hidden="true"/> Add expense
      <LockKeyhole size={14} aria-hidden="true" className="ml-1 hidden sm:block"/>
    </button>}
      {saved && !open && <p role="status" className="col-span-full text-sm font-semibold text-emerald-800">Expense saved to this job.</p>}
    {target === undefined ? jobActions : target && createPortal(jobActions,target)}
    <dialog aria-label="Private expenses" ref={dialog} onClose={event => {
      // React also forwards close events from the nested receipt preview.
      if (event.target !== event.currentTarget) return;
      setOpen(false);
      (adding ? trigger : history).current?.focus({preventScroll:true});
    }}
      className="ex-embedded m-auto max-h-[85dvh] w-[min(95vw,36rem)] overflow-y-auto overscroll-contain rounded-2xl bg-white p-3 backdrop:bg-slate-950/40">
      {open && <OpenExpenseDrawer {...props} onRecorded={() => setSaved(true)} startAdding={adding} close={() => dialog.current?.close()} />}
    </dialog>
  </>;
}

export function AssignedJobExpenses({client,id,recoveryKey}: {client:SupabaseClient; id:string; recoveryKey:string}) {
  const [assigned,setAssigned] = useState(false);
  useEffect(() => {
    let active = true;
    expenseRpc(client,{kind:'job',id}).read()
      .then(view => { if (active) setAssigned(view.kind === 'capture'); })
      .catch(() => { if (active) setAssigned(false); });
    return () => { active = false; };
  },[client,id]);
  return assigned ? <DurableExpenseDrawer client={client} scope={{kind:'job',id}} recoveryKey={recoveryKey} /> : null;
}
