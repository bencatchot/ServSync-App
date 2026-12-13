import { useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listContractorWorkDrafts } from '../drafts/durableDraftLaunchApi';
import { durableDraftListRowsToPresentation, type DurableDraftListPresentation } from '../drafts/durableDraftMappings';
import type { Estimate, Inspection } from '../../types';

export function ExpenseWorkspace({contractorId,estimates,jobs,renderExpenses,planningClient}:{
  contractorId:string; estimates:Estimate[]; jobs:Inspection[];
  planningClient?: SupabaseClient | null;
  renderExpenses:(kind:'job'|'estimate'|'draft',id:string,contractorId:string)=>ReactNode;
}) {
  const [selected,setSelected]=useState('');
  const [search,setSearch]=useState('');
  const [plans, setPlans] = useState<DurableDraftListPresentation[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setPlans([]);
    setFailed(false);
    if (planningClient) {
      void listContractorWorkDrafts(planningClient, { statuses: ['active', 'consumed'] })
        .then(rows => { if (current) setPlans(durableDraftListRowsToPresentation(rows)); })
        .catch(() => { if (current) setFailed(true); });
    }
    return () => { current = false; };
  }, [planningClient, contractorId, retry]);

  const options=[
    ...jobs.filter(j=>j.contractor_id===contractorId).map(j=>({kind:'job' as const,id:j.id,label:`Job · ${j.name || 'Untitled job'}`})),
    ...estimates.filter(e=>e.contractor_id===contractorId).map(e=>({kind:'estimate' as const,id:e.id,label:`Estimate · ${e.title || 'Untitled estimate'}`})),
    // An active plan or direct invoice may never have an estimate or field job.
    // Read the original draft scope, never infer a link from its display title.
    ...(planningClient ? plans : []).filter(d => d.contractorId === contractorId &&
      (d.status === 'active' || (d.status === 'consumed' && d.launchedOutputType === 'invoice' &&
        d.liveOutputId && d.liveOutputId === d.outputIdSnapshot)))
      .map(d => ({kind:'draft' as const, id:d.draftId,
        label:(d.status === 'active' ? 'Planning · ' : 'Invoice source · ') + d.title})),
  ];
  const active=options.find(o=>`${o.kind}:${o.id}`===selected);
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4" data-testid="contractor-expenses-workspace">
    <h2 className="text-xl font-bold">Expenses</h2>
    <p className="text-sm text-slate-600">Choose saved work to record private direct costs and receipt photos. Linked accepted estimates and jobs share the same expenses.</p>
    <label className="block text-sm font-semibold">Find work<input type="search" value={search} onChange={e=>setSearch(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-3" placeholder={planningClient ? 'Job, estimate or draft name' : 'Job or estimate name'} /></label>
    <label className="block text-sm font-semibold">Job or estimate{planningClient ? ' or draft' : ''}<select value={selected} onChange={e=>setSelected(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-3">
      <option value="">Select work</option>
      {options.filter(o=>`${o.kind}:${o.id}`===selected || o.label.toLowerCase().includes(search.toLowerCase())).map(o=><option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>{o.label}</option>)}
    </select></label>
    {planningClient && failed && <p role="alert">Saved drafts could not be loaded. <button type="button" onClick={() => setRetry(n => n + 1)} className="min-h-11 font-semibold underline">Retry</button></p>}
    {options.length===0 && <p>No saved jobs or estimates are available. Create work first, then add its expenses here.</p>}
    {active && renderExpenses(active.kind,active.id,contractorId)}
  </section>;
}
