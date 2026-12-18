import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WorkRecord } from './workRecords';

export type DirectJob = {draft:string; invoice:string; revision:string|null; closed:boolean};
export type SavedPlan = {draft:string; job:string|null; revision:string; closed:boolean; updated:string};
export type Snapshot = {can_change:boolean; jobs:DirectJob[]; plans?:SavedPlan[]};
export const savedJobPreview = import.meta.env?.VITE_SERVSYNC_JOB_CLOSEOUT_PREVIEW==='true' &&
  (import.meta.env.DEV || import.meta.env.VITE_SUPABASE_URL==='https://zpzdkoaubyjtsomccxya.supabase.co');

export function savedState(row:WorkRecord, snapshot?:Snapshot) {
  if (!row.key.startsWith('draft:') || row.unavailable || row.legacy || row.estimates.length) return;
  return snapshot?.plans?.find(plan=>plan.draft===row.key.slice(6) &&
    (row.job ? plan.job===row.job.id : !plan.job && plan.draft===row.draft?.draftId));
}

export function directInvoice(row:WorkRecord) {
  const [invoice] = row.invoices;
  if (row.job || row.legacy || row.draft || row.estimates.length || row.unavailable ||
      row.invoices.length !== 1 || invoice.job_id || invoice.estimate_id ||
      !row.key.startsWith('draft:') || row.aliases.filter(a=>a.startsWith('draft:')).length !== 1) return;
  return {draft:row.key.slice(6),invoice:invoice.id};
}

export function directState(row:WorkRecord, snapshot?:Snapshot) {
  const link = directInvoice(row);
  return link && snapshot?.jobs.find(j=>j.draft===link.draft && j.invoice===link.invoice);
}

export function useDirectJobs(client:Pick<SupabaseClient,'rpc'>, company:string, rows:WorkRecord[], editor?:string) {
  const links = rows.map(directInvoice).filter(Boolean);
  const plans = savedJobPreview ? rows.filter(r=>r.key.startsWith('draft:')).map(r=>[r.key,r.draft?.updatedAt,r.job?.id]) : [];
  const scope = JSON.stringify([company,links,plans,editor]);
  const enabled = !!company && (links.length>0 || plans.length>0 || Boolean(editor));
  const [state,setState] = useState<{scope:string; data?:Snapshot; failed?:boolean}>();
  const [retry,setRetry] = useState(0);
  const [saving,setSaving] = useState(false);
  const session = useRef<AbortController | null>(null);
  useEffect(()=>{
    if (!enabled) return;
    const request = new AbortController();
    session.current=request;
    setState(undefined);
    setSaving(false);
    void readStatus(client,company).then(data=>{
      if (!request.signal.aborted) setState({scope,data});
    }).catch(()=>{
      if (!request.signal.aborted) setState({scope,failed:true});
    });
    return ()=>request.abort();
  },[client,company,scope,enabled,retry]);

  const data = state?.scope===scope ? state.data : undefined;
  const failed = state?.scope===scope && state.failed;
  async function change(job:DirectJob) {
    if (saving || !data?.can_change || !data.jobs.includes(job)) return;
    const request=session.current;
    if (!request || request.signal.aborted) return;
    setSaving(true);
    try {
      const next=await readStatus(client,company,job);
      if (!next.jobs.some(j=>j.draft===job.draft && j.invoice===job.invoice && j.closed!==job.closed))
        throw new Error('Status not confirmed');
      if (!request.signal.aborted) setState({scope,data:next});
    } catch {
      if (!request.signal.aborted) setState({scope,failed:true});
    } finally {
      if (!request.signal.aborted) setSaving(false);
    }
  }
  const operation = useRef(false);
  async function move(plan:SavedPlan, action:string, adopt?:(job:string, current:()=>boolean)=>Promise<void>) {
    const request=session.current;
    if (!request || request.signal.aborted || operation.current || saving || !data?.can_change || !data.plans?.includes(plan)) return;
    operation.current=true;
    setSaving(true);
    try {
      const next=await readStatus(client,company,undefined,plan,action);
      const updated=next.plans?.find(r=>r.draft===plan.draft);
      if (!updated || updated.revision===plan.revision || updated.closed!==(action==='close_plan') ||
          (action.startsWith('complete_') && (!updated.job || (plan.job && updated.job!==plan.job)))) throw Error();
      if (!request.signal.aborted) {
        setState({scope,data:next});
        if (updated.job) await adopt?.(updated.job,()=>!request.signal.aborted);
      }
    } catch {
      if (!request.signal.aborted) setState({scope,failed:true});
    } finally {
      operation.current=false;
      if (!request.signal.aborted) setSaving(false);
    }
  }
  return {data,failed,saving,change,move,refresh:()=>setRetry(n=>n+1)};
}

async function readStatus(client:Pick<SupabaseClient,'rpc'>,company:string,job?:DirectJob,plan?:SavedPlan,action?:string):Promise<Snapshot> {
  const {data,error}=await client.rpc('servsync_direct_job_states',{
    p_contractor_id:company,
    ...(plan && {p_action:action,p_draft_id:plan.draft,p_revision:plan.revision}),
    ...(job && {p_action:job.closed?'reopen':'close',p_draft_id:job.draft,p_invoice_id:job.invoice,p_revision:job.revision}),
  });
  if (error || (data?.plans!==undefined && (!Array.isArray(data.plans) ||
      !data.plans.every((p:SavedPlan)=>typeof p?.draft==='string' && typeof p.closed==='boolean' &&
        typeof p.revision==='string' && typeof p.updated==='string' && (p.job===null || typeof p.job==='string'))))
      || typeof data?.can_change!=='boolean' || !Array.isArray(data.jobs) ||
      !data.jobs.every((j:DirectJob)=>typeof j?.draft==='string' && typeof j.invoice==='string' &&
        typeof j.closed==='boolean' && (typeof j.revision==='string'||(!j.closed&&j.revision===null))))
    throw new Error('Status unavailable');
  return data;
}
