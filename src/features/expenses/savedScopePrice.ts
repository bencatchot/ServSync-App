import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobWorkItem } from '../../types';
import { getContractorWorkDraft } from '../drafts/durableDraftLaunchApi';
import { canonicalStateFromEnvelope, durableCanonicalStateToComposer } from '../drafts/durableDraftComposerIntegration';
import type { ContractorWorkDraftEnvelope } from '../drafts/durableDraftLaunchTypes';
import { workingPrice } from '../work/pricingModel';

export type SavedScope = {draft:string; job:string; company:string; items?:JobWorkItem[]};

// First completion freezes the original pricing. Reconcile every source key, including
// open and reserved lines. Never sum just the completed lines or a progress invoice.
export function savedScopePrice(scope:SavedScope, envelope:ContractorWorkDraftEnvelope) {
  const {draft,items} = envelope;
  if (draft.id!==scope.draft || draft.contractor_id!==scope.company || draft.status!=='consumed' ||
      draft.launched_output_type!=='job' || draft.launched_job_id!==scope.job || draft.launched_job_id_snapshot!==scope.job ||
      draft.work_format!=='standard' || !items.length || items.length!==scope.items?.length ||
      items.some(i=>i.contractor_id!==scope.company || i.draft_id!==scope.draft)) return null;
  const canonical = canonicalStateFromEnvelope(envelope);
  const bySource = new Map(scope.items.map(i=>[i.source_key,i]));
  if (!canonical.items.every((line,index)=>{
    const current = bySource.get('work-draft-item:'+index);
    return current?.source_type==='work_draft_item' && current.inspection_id===scope.job &&
      current.contractor_id===scope.company && current.billable && current.billing_status!=='not_billable' &&
      (current.completion_status==='open' || current.completion_status==='completed') &&
      current.line_type===line.lineType && current.quantity===line.quantity && current.unit_price_cents===line.unitPriceCents &&
      (current.labor_hours ?? null)===line.laborHours;
  })) return null;
  return workingPrice(durableCanonicalStateToComposer(canonical));
}

export function useSavedScopePrice(client:SupabaseClient, scope?:SavedScope) {
  const [source,setSource] = useState<ContractorWorkDraftEnvelope>();
  const draft = scope?.draft;
  useEffect(()=>{
    let live = true;
    setSource(undefined);
    if (draft) void getContractorWorkDraft(client,draft)
      .then(value=>{ if (live) setSource(value); })
      .catch(()=>{ if (live) setSource(undefined); });
    return ()=>{live=false;};
  },[client,draft]);
  return scope && source ? savedScopePrice(scope,source) : null;
}
