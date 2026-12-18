import { directInvoice, directState, savedState, savedJobPreview, type Snapshot } from '../work/directJobStatus';
import { inspectionIsClosedJob } from '../jobs/status';
import type { WorkRecord } from '../work/workRecords';
import type { Estimate, Invoice } from '../../types';

function priced(doc: Estimate | Invoice) {
  return Number.isSafeInteger(doc.subtotal_cents) && Boolean(doc.line_items?.length) &&
    doc.line_items?.every(line => line.unit_price_cents != null) &&
    !(doc.job_labor_hours && doc.labor_rate_cents == null);
}

export function margin(revenue:number|null,costs:number|null) {
  if (revenue === null || costs === null) return null;
  const profit = revenue - costs;
  return {profit, percent: revenue > 0 ? profit / revenue * 100 : null};
}

export function jobClosed(row:WorkRecord, snapshot?:Snapshot) {
  if (savedJobPreview && row.draft?.status==='active' && !row.draft.intendedOutput && !row.draft.legacyInspectionId)
    return savedState(row,snapshot)?.closed ?? null;
  if (directInvoice(row)) return directState(row,snapshot)?.closed ?? null;
  return Boolean(row.job && inspectionIsClosedJob(row.job));
}

export function jobMargins(row:WorkRecord, costs:number|null, snapshot?:Snapshot) {
  const estimate = row.estimates.find(e=>e.status==='accepted');
  const closed = jobClosed(row,snapshot);
  const issued = row.invoices.filter(i=>['sent','viewed','partially_paid','overdue','paid'].includes(i.status));
  const known = !row.unavailable && issued.length>0;
  const projected = !row.unavailable && estimate && priced(estimate) ? estimate.subtotal_cents : null;
  const billed = known && issued.every(i=>priced(i) && Number.isSafeInteger(i.discount_cents))
    ? issued.reduce((total,i)=>total+i.subtotal_cents-i.discount_cents,0) : null;
  const collected = known && issued.every(i=>Number.isSafeInteger(i.amount_paid_cents))
    ? issued.reduce((total,i)=>total+i.amount_paid_cents,0) : null;
  return {closed,projected,billed,collected,projection:margin(projected,costs),invoiced:margin(billed,costs)};
}
