import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WorkRecord } from './workRecords';

export type DirectJob = {draft:string; invoice:string; revision:string|null; closed:boolean};
export type Snapshot = {can_change:boolean; jobs:DirectJob[]};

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

export function useDirectJobs(client:SupabaseClient, company:string, rows:WorkRecord[]) {
  const links = rows.map(directInvoice).filter(Boolean);
  const scope = JSON.stringify([company,links]);
  const enabled = links.length>0;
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
  return {data,failed,saving,change,refresh:()=>setRetry(n=>n+1)};
}

async function readStatus(client:SupabaseClient,company:string,job?:DirectJob):Promise<Snapshot> {
  const {data,error}=await client.rpc('servsync_direct_job_states',{
    p_contractor_id:company,
    ...(job && {p_action:job.closed?'reopen':'close',p_draft_id:job.draft,p_invoice_id:job.invoice,p_revision:job.revision}),
  });
  if (error || typeof data?.can_change!=='boolean' || !Array.isArray(data.jobs) ||
      !data.jobs.every((j:DirectJob)=>typeof j?.draft==='string' && typeof j.invoice==='string' &&
        typeof j.closed==='boolean' && (typeof j.revision==='string'||(!j.closed&&j.revision===null))))
    throw new Error('Status unavailable');
  return data;
}
