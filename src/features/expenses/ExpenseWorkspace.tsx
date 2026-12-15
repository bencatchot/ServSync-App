import { useDirectJobs, type Snapshot } from '../work/directJobStatus';
import { useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listContractorWorkDrafts } from '../drafts/durableDraftLaunchApi';
import { durableDraftListRowsToPresentation, type DurableDraftListPresentation } from '../drafts/durableDraftMappings';
import type { Estimate, Inspection, Invoice } from '../../types';
import { workRecords, workAnchor, workStep, type WorkRecord } from '../work/workRecords';
import { formatMoney } from '../../utils/format';
import { expenseRpc } from './durableGateway';
import { jobMargins, jobClosed } from './jobMargins';

type Props = {
  contractorId:string; estimates:Estimate[]; jobs:Inspection[]; invoices:Invoice[];
  planningClient?: SupabaseClient | null; client:SupabaseClient;
  renderExpenses:(kind:'job'|'estimate'|'draft',id:string,contractorId:string,aliases?:string[])=>ReactNode;
  openWork?:(key:string)=>void;
};
const button='min-h-11 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-blue-800 aria-pressed:bg-blue-700 aria-pressed:text-white';
const money = (n:number|null) => n===null ? '—' : formatMoney(n);

function MarginCard({row,snapshot,client,renderExpenses,contractorId,openWork}: Props & {row:WorkRecord;snapshot?:Snapshot}) {
  const [costs,setCosts]=useState<number|null>();
  const [show,setShow]=useState(false);
  const [retry,setRetry]=useState(0);
  const anchor=workAnchor(row);
  const kind=anchor?.kind, id=anchor?.id;
  useEffect(()=>{
    if (!kind || !id || show) return;
    let current=true;
    setCosts(undefined);
    void expenseRpc(client,{kind,id}).read().then(view=>{
      if(current) setCosts(view.kind==='manage'?view.costsCents:null);
    }).catch(()=>{if(current) setCosts(null);});
    return ()=>{current=false;};
  },[client,id,kind,retry,show]);
  if (!anchor) return null;
  const report=jobMargins(row,costs??null,snapshot);
  const {closed}=report;
  const stage=workStep(row,[],true).stage;
  const profit=(value:typeof report.projection)=>value
    ? money(value.profit) + (value.percent===null?'':' · '+value.percent.toFixed(1)+'%') : '—';
  return <article className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <h3 className="break-words font-bold text-slate-950">{row.title || 'Untitled job'}</h3>
      <span className="text-xs font-semibold text-blue-800">{closed===null?'Status unavailable':closed?'Closed':'Open'} · {stage}</span>
    </div>
    {!show && <dl className="grid grid-cols-2 gap-3 text-sm tabular-nums lg:grid-cols-3">
      {[
        ['Direct costs',costs===undefined?'Loading…':money(costs)],
        ['Paid on invoices incl. tax',money(report.collected)],
        ['Accepted estimate',money(report.projected)],
        ['Projected profit · margin',profit(report.projection)],
        ['Invoiced to date after discounts',money(report.billed)],
        ['Invoiced profit · margin to date',profit(report.invoiced)],
      ].map(([title,value])=><div key={title}><dt className="text-slate-600">{title}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
    </dl>}
    {!show && costs===null && <button className={button} onClick={()=>setRetry(v=>v+1)}>Costs unavailable · Retry</button>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} aria-expanded={show} onClick={()=>setShow(!show)}>{show?'Back to margin':'Expenses'}</button>
      {openWork && <button type="button" className={button} onClick={()=>openWork(row.key)}>Job overview</button>}
    </div>
    {show && renderExpenses(anchor.kind,anchor.id,contractorId,row.aliases)}
  </article>;
}

export function ExpenseWorkspace(props:Props) {
  const {contractorId,estimates,jobs,invoices,planningClient}=props;
  const [filter,setFilter]=useState('All');
  const [limit,setLimit]=useState(8);
  const [search,setSearch]=useState('');
  const [plans,setPlans]=useState<DurableDraftListPresentation[]>();
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(() => {
    let current = true;
    setPlans(undefined);
    setFailed(false);
    if (planningClient) {
      void listContractorWorkDrafts(planningClient, { statuses: ['active', 'consumed'] })
        .then(rows => { if (current) setPlans(durableDraftListRowsToPresentation(rows)); })
        .catch(() => { if (current) setFailed(true); });
    }
    return () => { current = false; };
  }, [planningClient, contractorId, retry]);

  const rows=workRecords(contractorId,planningClient ? plans??[] : [],jobs,estimates,invoices);
  const direct=useDirectJobs(props.client,contractorId,rows);
  const closed=(row:WorkRecord)=>jobClosed(row,direct.data);
  const visible=rows.filter(row=>workAnchor(row) &&
    (filter==='All'||closed(row)===(filter==='Closed')) &&
    row.title.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="space-y-3" data-testid="contractor-expenses-workspace">
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-xl font-bold">Job margins</h2>
      <p className="text-sm text-slate-600">Each margin subtracts recorded direct costs from its own pre-tax basis. Projected uses the accepted estimate. Invoiced uses issued invoices only. Payments are shown separately.</p>
      <p className="text-xs text-slate-600">A dash means unavailable. Payment does not close a job. Invoiced margin compares billing to date with all recorded costs. Excludes business overhead. This is not a tax or net profit report.</p>
      <input type="search" value={search} onChange={e=>{setSearch(e.target.value);setLimit(8);}} aria-label="Find work" className="block w-full rounded-lg border border-slate-300 p-3" placeholder="Search jobs" />
      <div className="flex flex-wrap items-center gap-2">
        {['All','Open','Closed'].map(f=><button key={f} type="button" aria-pressed={f===filter} className={button} onClick={()=>{setFilter(f);setLimit(8);}}>{f}</button>)}
      </div>
      {rows.some(r=>closed(r)===null) && (direct.failed || direct.data
        ? <p role="status">Some jobs have unconfirmed status. See All until refreshed. <button className={button} onClick={direct.refresh}>Refresh status</button></p>
        : <p role="status">Checking job status…</p>)}
      {failed && <p role="alert">Some planning records are unavailable. <button className={button} onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
      {rows.some(row=>!workAnchor(row)) && <p className="text-xs text-slate-600">Records without a verified cost link remain in Work.</p>}
    </div>
    {planningClient && !plans && !failed ? <p role="status">Loading jobs…</p> : <>
      {!visible.length && <p>No matching jobs.</p>}
      {visible.slice(0,limit).map(row=><MarginCard key={row.key+':'+workAnchor(row)?.id} {...props} row={row} snapshot={direct.data}/>)}
      {visible.length>limit && <button type="button" className={button} onClick={()=>setLimit(n=>n+8)}>Show more jobs</button>}
    </>}
  </section>;
}
