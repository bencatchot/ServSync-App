import type { SupabaseClient } from '@supabase/supabase-js';
import type { DurableDraftLoadedOutput } from '../drafts/DurableDraftWorkspace';
import type { Estimate, Invoice } from '../../types';
import { completeDurableOperation, durableOperationKey } from '../reliability/durableOperation';
import { customerEstimate, customerInvoice, pricingError } from './pricingModel';

import type { SharedDraftComposerDraft } from '../drafts/draftComposerTypes';

export type DraftReview = {
  kind: 'estimate' | 'invoice'; draft: SharedDraftComposerDraft; company: string; draftId: string;
  customer: string; property: string;
};

type Output = Exclude<DurableDraftLoadedOutput, {type:'job'}>;
export type DraftSaveResult = { output: Output; message: string; retrySave?: boolean };
const normalize = (value?: string | null) => value?.trim() || '';
function subjectMatches(doc: Estimate | Invoice, request: DraftReview) {
  const d = request.draft;
  return doc.contractor_id === request.company && doc.status === 'draft'
    && normalize(doc.service_request_id) === normalize(d.service_request_id)
    && (d.subject_type === 'local' ? doc.local_contact_id === d.local_contact_id && !doc.homeowner_user_id
      && normalize(doc.local_home_id) === normalize(d.local_home_id)
      : doc.homeowner_user_id === d.homeowner_user_id && !doc.local_contact_id && normalize(doc.home_id) === normalize(d.home_id));
}

function coreLines(doc: Estimate | Invoice, details: boolean) {
  return JSON.stringify([...(doc.line_items ?? [])].sort((a,b) => a.sort_order - b.sort_order).map(l =>
    [l.line_type, normalize(l.line_title || l.description), l.quantity, normalize(l.unit), l.unit_price_cents,
      l.labor_hours || 0, ...(details ? [normalize(l.customer_description), normalize(l.model_spec), l.supply_status || ''] : [])]));
}

function schedule(doc: Estimate | Invoice) {
  return JSON.stringify(('invoice_type' in doc ? [] : [...doc.payment_schedule_items ?? []])
    .sort((a,b) => a.sort_order - b.sort_order)
    .map(r => [r.invoice_type, r.label.trim(), r.amount_type, r.amount_value, r.calculated_amount_cents, r.due_trigger.trim()]));
}

export function matchesReview(actual: Estimate | Invoice, expected: Estimate | Invoice, request: DraftReview) {
  return subjectMatches(actual, request) && actual.title === expected.title && normalize(actual.scope) === normalize(expected.scope)
    && actual.subtotal_cents === expected.subtotal_cents && actual.total_cents === expected.total_cents
    && normalize(actual.terms) === normalize(expected.terms) && normalize(actual.notes) === normalize(expected.notes)
    && (actual.tax_cents || 0) === (expected.tax_cents || 0)
    && actual.labor_mode === expected.labor_mode && (actual.labor_rate_cents || 0) === (expected.labor_rate_cents || 0)
    && (actual.job_labor_hours || 0) === (expected.job_labor_hours || 0)
    && coreLines(actual, true) === coreLines(expected, true) && schedule(actual) === schedule(expected)
    && ('invoice_type' in expected ? 'invoice_type' in actual && !actual.job_id && !actual.estimate_id
      && !actual.amount_paid_cents && actual.invoice_type === expected.invoice_type
      && (actual.tax_rate_percent || 0) === (expected.tax_rate_percent || 0)
      && (!expected.discount_value || (actual.discount_type === expected.discount_type && actual.discount_value === expected.discount_value))
      && normalize(actual.discount_reason) === normalize(expected.discount_reason)
      && actual.discount_cents === expected.discount_cents && actual.due_at?.slice(0,10) === expected.due_at?.slice(0,10)
      : !('invoice_type' in actual) && !actual.inspection_id);
}

// Only the fresh output of this confirmed launch is eligible. The durable
// launch key protects document creation.
export async function finishPricing(client: SupabaseClient, output: Output, request: DraftReview,
  current: () => boolean): Promise<DraftSaveResult> {
  const { kind, draft } = request;
  const { id, record } = output;
  const stop = {output, message:'Check the saved draft. Its details could not be confirmed.'};
  const doc = kind === 'invoice' ? customerInvoice(draft) : customerEstimate(draft);
  if (!current() || kind !== output.type || id !== record.id || !subjectMatches(record,request)
    || pricingError(draft,kind) || record.title !== draft.title.trim() || record.subtotal_cents !== doc.subtotal_cents
    || coreLines(doc,false) !== coreLines(record,false) || normalize(record.scope) !== draft.scope.trim()
    || ('invoice_type' in record ? record.job_id || record.estimate_id || record.amount_paid_cents : record.inspection_id)) return stop;

  let saved = output;
  const invoice = kind === 'invoice';
  const scope = 'contractor:' + request.company + ':' + kind + ':' + id;
  const payload = {
    homeowner_user_id: record.homeowner_user_id, local_contact_id: record.local_contact_id,
    home_id: record.home_id, local_home_id: record.local_home_id, service_request_id: record.service_request_id,
    title: doc.title, scope: doc.scope, notes: doc.notes, terms: doc.terms,
    subtotal_cents: doc.subtotal_cents, total_cents: doc.total_cents,
    labor_mode: record.labor_mode, labor_rate_cents: record.labor_rate_cents, job_labor_hours: record.job_labor_hours,
    material_total_cents: doc.material_total_cents, labor_total_cents: doc.labor_total_cents,
    fee_total_cents: doc.fee_total_cents, other_total_cents: doc.other_total_cents,
    tax_cents: doc.tax_cents, tax_rate_percent: invoice ? doc.tax_rate_percent : null,
    line_items: doc.line_items?.map(l => ({
      line_type: l.line_type, description: l.description, line_title: l.line_title, customer_description: l.customer_description,
      model_spec: l.model_spec, supply_status: l.supply_status, quantity: l.quantity, unit: l.unit,
      unit_price_cents: l.unit_price_cents, labor_hours: l.labor_hours, sort_order: l.sort_order,
    })),
    ...('invoice_type' in doc && 'invoice_type' in record ? {
      invoice_number: record.invoice_number, job_id: null, estimate_id: null,
      discount_cents: doc.discount_cents, discount_type: doc.discount_type, discount_value: doc.discount_value,
      discount_reason: doc.discount_reason, due_at: doc.due_at,
    } : {
      inspection_id: null, payment_schedule_items: ('payment_schedule_items' in doc ? doc.payment_schedule_items : [])?.map(r => ({
        invoice_type:r.invoice_type, label:r.label, amount_type:r.amount_type, amount_value:r.amount_value,
        due_trigger:r.due_trigger, calculated_amount_cents:r.calculated_amount_cents, sort_order:r.sort_order, linked_invoice_id:null,
      })),
    }),
  };
  const readDraft = async () => {
    const table = invoice ? 'invoices' : 'estimates';
    const fields = invoice ? '*,line_items:invoice_line_items(*)' : '*,line_items:estimate_line_items(*),payment_schedule_items:estimate_payment_schedule_items(*)';
    const { data, error } = await client.from(table).select(fields).eq('contractor_id',request.company).eq('id',id).single();
    if (error || !data) throw new Error();
    return data as unknown as Estimate | Invoice;
  };
  try {
    let actual = await readDraft();
    if (!matchesReview(actual, doc, request)) {
      if (actual.updated_at !== record.updated_at || !subjectMatches(actual, request)
        || coreLines(actual,true) !== coreLines(record,true) || actual.id !== id
        || ('invoice_type' in actual ? actual.amount_paid_cents || actual.job_id || actual.estimate_id : actual.inspection_id)) return stop;
      const key = await durableOperationKey(scope,payload);
      if (!current()) return stop;
      const { data, error } = invoice
        ? await client.rpc('servsync_save_invoice_draft_idempotent', {p_invoice_id:id,p_operation_key:key,p_payload:payload})
        : await client.rpc('servsync_save_estimate_draft_idempotent', {p_estimate_id:id,p_operation_key:key,p_payload:payload});
      if (error || data?.[kind]?.id !== id) throw new Error();
      actual = await readDraft();
      await completeDurableOperation(scope,key,payload);
    }
    if (!current() || actual.id !== id || !matchesReview(actual,doc,request)) return stop;
    if (output.type === 'invoice' && 'invoice_type' in actual) saved = {...output,record:actual};
    else if (output.type === 'estimate' && !('invoice_type' in actual)) saved = {...output,record:actual};
    else return stop;
  } catch {
    return {output, retrySave:true, message:'The document exists, but its final details could not be confirmed. Nothing was sent. Retry saving this same draft.'};
  }
  return {output:saved, message:'Draft saved in this job. Nothing was sent.'};
}
