import type { Estimate, Invoice } from '../../types';
import type { SharedDraftComposerDraft as Draft } from '../drafts/draftComposerTypes';
import { cleanHumanWrittenText, cleanHumanTextInputOnBlur, cleanHumanTextInputOnKeyUp } from '../../textCleanup';
import { createDefaultEstimatePaymentScheduleDraft, validateEstimatePaymentScheduleForSave, type EstimatePaymentScheduleDraft } from '../estimates/paymentSchedule';
import { draftEstimatePreview, estimatePreviewError } from '../onboarding/estimatePreview';

export const writing = { spellCheck: true, autoCapitalize: 'sentences', autoCorrect: 'on',
  onBlur: cleanHumanTextInputOnBlur, onKeyUp: cleanHumanTextInputOnKeyUp } as const;

export type DocumentKind = 'estimate' | 'invoice';
export type PricingOptions = {
  customerNotes: string; terms: string; schedule: EstimatePaymentScheduleDraft;
  tax: string; discount: string; discountType: 'percentage' | 'amount'; reason: string; due: string;
};
export const defaults: PricingOptions = {
  customerNotes: '', terms: '', schedule: createDefaultEstimatePaymentScheduleDraft(),
  tax: '', discount: '', discountType: 'amount', reason: '', due: '',
};

export function invoiceSettings(o: PricingOptions) {
  return Boolean(o.tax || o.discount || o.reason || o.due);
}

// The neutral work record has no terms, tax, schedule or catalog columns.
// Never serialize these into contractor notes or silently discard them.
export function needsDocument(draft: Draft) {
  const o = draft.pricingOptions ?? defaults;
  return Boolean(o.customerNotes || o.terms || o.schedule.explicit || invoiceSettings(o)
    || draft.line_items.some(l => l.model_spec || l.supply_status));
}

// Match the existing invoice editor's $1,000 and 8.25% input formats.
const percent = (value: string) => Number(value.replace(/%/g, '').trim());
const amount = (o: PricingOptions) => o.discountType === 'percentage'
  ? percent(o.discount) : Number(o.discount.replace(/[$,]/g, '').trim());

export function adjustments(subtotal: number, o: PricingOptions) {
  const discount = Math.min(subtotal, Math.round(o.discountType === 'percentage'
    ? subtotal * amount(o) / 100 : amount(o) * 100));
  const tax = Math.round((subtotal - discount) * percent(o.tax) / 100);
  return { discount, tax, total: subtotal - discount + tax };
}

export function pricingError(draft: Draft, kind: DocumentKind) {
  const problem = estimatePreviewError(draft, kind);
  if (problem) return problem.replace(/draft title/i, 'job title');
  if (draft.line_items.some(l => !(Number(l.quantity) > 0))) return 'Enter a positive quantity on each line.';
  const o = draft.pricingOptions ?? defaults;
  if (kind === 'estimate') return validateEstimatePaymentScheduleForSave(o.schedule, draftEstimatePreview(draft).subtotal_cents).error;
  if ([percent(o.tax), amount(o)].some(v => !Number.isFinite(v) || v < 0)
    || percent(o.tax) > 100 || (o.discountType === 'percentage' && amount(o) > 100))
    return 'Check the invoice discount and tax. Percentages must be between 0 and 100.';
  return '';
}

// One allowlisted projection for review, PDF and final document save.
export function customerEstimate(draft: Draft): Estimate {
  const o = draft.pricingOptions ?? defaults;
  const doc = draftEstimatePreview(draft);
  const { rows } = validateEstimatePaymentScheduleForSave(o.schedule, doc.subtotal_cents);
  return { ...doc, title: draft.title.trim(), scope: cleanHumanWrittenText(draft.scope),
    notes: cleanHumanWrittenText(o.customerNotes), terms: cleanHumanWrittenText(o.terms),
    payment_schedule_items: rows.map((row, i) => ({ ...row, id: 'preview-' + i, estimate_id: doc.id, created_at: '', updated_at: '' })),
    line_items: doc.line_items?.map(l => ({ ...l, line_title: l.line_title?.trim(), description: l.description.trim(),
      customer_description: cleanHumanWrittenText(l.customer_description ?? ''), unit: l.unit.trim() || 'each' })),
  };
}

export function customerInvoice(draft: Draft): Invoice {
  const o = draft.pricingOptions ?? defaults;
  const doc = customerEstimate(draft);
  const { discount, tax, total } = adjustments(doc.subtotal_cents, o);
  return {
    id: 'preview-only', contractor_id: '', homeowner_user_id: null, local_contact_id: null, service_request_id: null,
    title: doc.title, scope: doc.scope, notes: doc.notes, terms: doc.terms, created_at: '', updated_at: '',
    subtotal_cents: doc.subtotal_cents, material_total_cents: doc.material_total_cents, labor_total_cents: doc.labor_total_cents,
    fee_total_cents: doc.fee_total_cents, other_total_cents: doc.other_total_cents,
    job_labor_hours: doc.job_labor_hours, labor_rate_cents: doc.labor_rate_cents, labor_mode: doc.labor_mode,
    tax_cents: tax, tax_rate_percent: percent(o.tax), total_cents: total,
    status: 'draft', invoice_type: 'total', invoice_number: 'Preview only',
    job_id: null, estimate_id: null, amount_paid_cents: 0, discount_cents: discount, discount_type: o.discountType,
    discount_value: o.discountType === 'percentage' ? amount(o) : Math.round(amount(o)*100)/100, discount_reason: cleanHumanWrittenText(o.reason),
    issued_at: null, due_at: o.due ? o.due + 'T12:00:00.000Z' : null, paid_at: null, voided_at: null,
    line_items: doc.line_items?.map(l => ({
      id: l.id, invoice_id: 'preview-only', line_type: l.line_type,
      description: l.description, line_title: l.line_title, model_spec: l.model_spec, supply_status: l.supply_status,
      customer_description: l.customer_description, quantity: l.quantity, unit: l.unit,
      labor_hours: l.labor_hours, unit_price_cents: l.unit_price_cents,
      sort_order: l.sort_order, created_at: '', updated_at: '',
    })),
  };
}
