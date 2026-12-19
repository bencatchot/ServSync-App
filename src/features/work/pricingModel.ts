import { customerLineText } from '../work-composer/equipmentDescription';
import { draftJobLineProblem } from '../jobs/draftJobMappings';
import { workComposerDraftFinancialBreakdown, workComposerLineCanTrackLaborHours, workComposerDraftHasLaborHoursWithoutRate, workComposerPriceInputIsBlank } from '../work-composer/workComposerDrafts';
import type { Estimate, Invoice } from '../../types';
import type { SharedDraftComposerDraft as Draft } from '../drafts/draftComposerTypes';
import { cleanHumanWrittenText, cleanHumanTextInputOnBlur, cleanHumanTextInputOnKeyUp } from '../../textCleanup';
import {
  createDefaultEstimatePaymentScheduleDraft, estimatePaymentScheduleRowsForDraft,
  parseEstimatePaymentScheduleAmount, validateEstimatePaymentScheduleForSave, type EstimatePaymentScheduleDraft,
} from '../estimates/paymentSchedule';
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

export function workingPrice(form:Draft) {
  if (pricingIssue(form,'invoice')) return null;
  const {subtotalCents} = workComposerDraftFinancialBreakdown(form);
  const price = subtotalCents - adjustments(subtotalCents,form.pricingOptions ?? defaults).discount;
  return Number.isSafeInteger(price) && price>=0 ? price : null;
}

export type PricingIssue = {
  field: 'title' | 'customer' | 'scope' | 'description' | 'quantity' | 'price' | 'hours'
    | 'rate' | 'jobHours' | 'scheduleAmount' | 'scheduleType' | 'tax' | 'discount';
  index?: number;
  message: string;
};

export function pricingIssue(draft: Draft, kind: DocumentKind | 'plan'): PricingIssue | undefined {
  if (!draft.title.trim()) return {field:'title', message:'Enter a job title.'};
  if (kind === 'estimate' && !draft.scope.trim()) {
    return {field:'scope', message:'Describe the scope of work for this estimate.'};
  }
  const lines = draft.line_items;
  if (kind !== 'plan' && !lines.length) {
    return {field:'description', index:0, message:'Line 1 — enter a description and a price to start.'};
  }
  const needsPrice = kind === 'estimate' && lines.every(line => workComposerPriceInputIsBlank(line.unit_price));
  for (const [index,line] of lines.entries()) {
    const name = line.line_title.trim();
    const label = 'Line ' + (index + 1) + (name ? ' · ' + name : '');
    const field = draftJobLineProblem(line);
    if (field === 'description') return {field, index, message:label + ' — enter a description or remove this line.'};
    if (field === 'quantity' || (kind !== 'plan' && !(Number(line.quantity) > 0))) {
      return {field:'quantity', index, message:label + (kind === 'plan'
        ? ' — enter a quantity of 0 or more.' : ' — enter a quantity greater than 0.')};
    }
    if (field === 'price') return {field, index, message:label + ' — enter a valid unit price of $0 or more.'};
    if (needsPrice) return {field:'price', index, message:label + ' — price at least one line for an estimate. Use 0 for included work.'};
    if (kind === 'invoice' && workComposerPriceInputIsBlank(line.unit_price)) {
      return {field:'price', index, message:label + ' — enter a unit price. Price every line on an invoice, using 0 for included work.'};
    }
    if (draft.labor_mode === 'line_specific' && Number(line.labor_hours) > 0 && !workComposerLineCanTrackLaborHours(line)) {
      return {field:'hours', index, message:label + ' — choose Material or Service / Other, or clear the line hours.'};
    }
    if (field === 'hours' || (line.labor_hours.trim() && !Number.isFinite(Number(line.labor_hours)))) {
      return {field:'hours', index, message:label + ' — enter labor hours of 0 or more, or clear the field.'};
    }
  }
  const labor = laborInputIssue(draft);
  if (labor) return labor;
  if (kind === 'plan') return;
  if (workComposerDraftHasLaborHoursWithoutRate(draft)) {
    return {field:'rate', message:'Enter a labor rate for the hours you added, or clear those hours.'};
  }
  const o = draft.pricingOptions ?? defaults;
  if (kind === 'estimate') {
    const subtotal = draftEstimatePreview(draft).subtotal_cents;
    const { error } = validateEstimatePaymentScheduleForSave(o.schedule, subtotal);
    if (error) {
      const rows = estimatePaymentScheduleRowsForDraft(o.schedule, subtotal);
      const duplicate = rows.findIndex((r, i) => r.invoice_type === 'deposit' && rows.findIndex(v => v.invoice_type === 'deposit') !== i);
      if (duplicate >= 0) return {field:'scheduleType',index:duplicate,message:'Payment ' + (duplicate + 1) + ' — ' + error};
      const index = rows.findIndex(r => parseEstimatePaymentScheduleAmount(r.amount_value) === null);
      return {field:'scheduleAmount', index, message:'Payment ' + (index + 1) + ' — enter an amount of 0 or more.'};
    }
  } else {
    const discount = amount(o);
    if (!Number.isFinite(discount) || discount < 0 || (o.discountType === 'percentage' && discount > 100)) {
      return {field:'discount', message:o.discountType === 'percentage'
        ? 'Enter a discount between 0 and 100%.' : 'Enter a discount of $0 or more.'};
    }
    const tax = percent(o.tax);
    if (!Number.isFinite(tax) || tax < 0 || tax > 100) return {field:'tax',message:'Enter a tax rate between 0 and 100%.'};
  }
  // Retain the shared preview guard if its rules change.
  const fallback = estimatePreviewError(draft, kind);
  if (fallback) return {field:'scope', message:fallback};
}

export function pricingError(draft: Draft, kind: DocumentKind) {
  return pricingIssue(draft, kind)?.message ?? '';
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
      customer_description: customerLineText(l.customer_description ?? ''), unit: l.unit.trim() || 'each' })),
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

export function laborInputIssue(draft: Draft): PricingIssue | undefined {
  const rate = Number(draft.labor_rate.replace(/[$,]/g,''));
  if (draft.labor_rate.trim() && (workComposerPriceInputIsBlank(draft.labor_rate) || !Number.isFinite(rate) || rate < 0)) {
    return {field:'rate', message:'Enter a labor rate of $0 or more, or clear the field.'};
  }
  const hours = Number(draft.job_labor_hours);
  if (!Number.isFinite(hours) || hours < 0) {
    return {field:'jobHours', message:'Enter total labor hours of 0 or more, or clear the field.'};
  }
}
