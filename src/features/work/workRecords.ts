import type { Estimate, Inspection, Invoice, JobWorkItem } from '../../types';
import type { DurableDraftListPresentation as Draft } from '../drafts/durableDraftMappings';
import { canRequestScheduleInvoice, invoiceForScheduleRow } from '../estimates/depositWorkflow';
import {
  estimatePaymentScheduleDisplayWarning,
  sortedEstimatePaymentScheduleRows,
} from '../estimates/paymentSchedule';
import { inspectionIsOpenJob, inspectionJobStatus, inspectionJobStatusLabel } from '../jobs/status';
import { isComposerDraftJob } from '../jobs/jobRecordSelectors';
import { jobWorkItemCanInvoice } from '../jobs/workItemSummary';
type WorkAnchor = { kind: 'job' | 'estimate' | 'draft'; id: string };
import { formatMoney } from '../../utils/format';

export type WorkRecord = {
  key: string;
  aliases: string[];
  title: string;
  job?: Inspection;
  legacy?: Inspection;
  draft?: Draft;
  estimates: Estimate[];
  invoices: Invoice[];
  unavailable?: boolean;
  unlinked?: boolean;
};

export function workRecords(
  contractorId: string,
  drafts: Draft[],
  jobs: Inspection[],
  estimates: Estimate[],
  invoices: Invoice[],
) {
  const rows: WorkRecord[] = [];
  const byId = new Map<string, WorkRecord>();
  function add(key: string, title: string) {
    const row: WorkRecord = { key, aliases: [], title, estimates: [], invoices: [] };
    rows.push(row);
    index(row, key);
    return row;
  }
  function index(row: WorkRecord, key: string) {
    byId.set(key, row);
    row.aliases.push(key);
  }
  const own = (record: { contractor_id: string }) => record.contractor_id === contractorId;
  const sources = drafts.filter((d) => d.contractorId === contractorId && d.status !== 'discarded');
  const imported = new Set(sources.map((d) => d.legacyInspectionId).filter(Boolean));
  for (const job of jobs.filter(own)) {
    if (byId.has('job:' + job.id)) continue;
    if (isComposerDraftJob(job)) {
      if (!byId.has('legacy:' + job.id) && !imported.has(job.id))
        add('legacy:' + job.id, job.name).legacy = job;
    } else add('job:' + job.id, job.name).job = job;
  }
  for (const e of estimates.filter(own)) {
    const key = 'estimate:' + e.id;
    if (byId.has(key)) continue;
    // Require the reciprocal link. A one-sided legacy pointer cannot grant access.
    const candidate = byId.get('job:' + e.inspection_id);
    const linked = e.status === 'accepted' && candidate?.job?.estimate_id === e.id ? candidate : undefined;
    const row = linked ?? add(key, e.title);
    if (linked) index(row, key);
    else if (e.inspection_id || rows.some((r) => r.job?.estimate_id === e.id)) row.unavailable = true;
    else row.unlinked = true;
    row.estimates.push(e);
  }
  for (const i of invoices.filter(own)) {
    const key = 'invoice:' + i.id;
    if (byId.has(key)) continue;
    const job = i.job_id ? byId.get('job:' + i.job_id) : undefined;
    const estimate = i.estimate_id ? byId.get('estimate:' + i.estimate_id) : undefined;
    const conflict =
      (i.job_id && !job) || (i.estimate_id && !estimate) || (job && estimate && job !== estimate);
    const linked = conflict ? undefined : (job ?? estimate);
    const row = linked ?? add(key, i.title || i.invoice_number);
    if (linked) index(row, key);
    else if (conflict) row.unavailable = true;
    else row.unlinked = true;
    row.invoices.push(i);
  }
  for (const draft of sources) {
    const key = 'draft:' + draft.draftId;
    if (byId.has(key)) continue;
    // The immutable source survives consumption. Never attach using a snapshot alone.
    const output =
      draft.status === 'consumed' &&
      draft.outputAvailable &&
      draft.liveOutputId &&
      draft.liveOutputId === draft.outputIdSnapshot
        ? byId.get(draft.launchedOutputType + ':' + draft.liveOutputId)
        : undefined;
    if (output) {
      if (draft.launchedOutputType === 'estimate') output.unlinked = false;
      index(output, key);
      if (!output.key.startsWith('draft:')) output.key = key;
    } else {
      const row = add(key, draft.title);
      row.draft = draft;
      row.unavailable = draft.status === 'consumed';
    }
  }
  // Recent planning work should be findable alongside older operational jobs.
  const updated = (row: WorkRecord) => Math.max(0, Date.parse(row.draft?.updatedAt ?? '') || 0,
    ...[row.legacy, row.job, ...row.estimates, ...row.invoices].map(d => Date.parse(d?.updated_at ?? '') || 0));
  return rows.map(row => ({row, time:updated(row)})).sort((a,b) => b.time - a.time).map(({row})=>row);
}

export const workFilters = {
  all: 'All jobs', attention: 'Needs attention', drafts: 'Planning', estimates: 'Estimates', active: 'Active jobs',
} as const;
export type WorkFilter = keyof typeof workFilters;

export function matchesWorkFilter(row: WorkRecord, attention: boolean, filter: WorkFilter) {
  switch (filter) {
    case 'all': return true;
    case 'attention': return attention;
    case 'drafts': return Boolean(row.legacy || row.draft || row.estimates.some(e => e.status === 'draft')
      || row.invoices.some(i => i.status === 'draft'));
    case 'estimates': return row.estimates.length > 0;
    case 'active': return Boolean(row.job && inspectionIsOpenJob(row.job));
  }
}

export function workAnchor(row: WorkRecord): WorkAnchor | null {
  if (row.job) return { kind: 'job', id: row.job.id };
  if (row.estimates.length === 1) return { kind: 'estimate', id: row.estimates[0].id };
  if (row.draft?.status === 'active') return { kind: 'draft', id: row.draft.draftId };
  // A standalone invoice may only use its own verified planning origin.
  if (!row.unavailable && row.invoices.length === 1 && row.key.startsWith('draft:'))
    return { kind: 'draft', id: row.key.slice('draft:'.length) };
  return null;
}

export function nextScheduleRow(estimate: Estimate, invoices: Invoice[]) {
  const rows = sortedEstimatePaymentScheduleRows(estimate);
  if (
    estimate.status !== 'accepted' ||
    estimatePaymentScheduleDisplayWarning(estimate) ||
    rows.some(
      (r) =>
        r.estimate_id !== estimate.id ||
        !Number.isSafeInteger(r.calculated_amount_cents) ||
        r.calculated_amount_cents <= 0,
    )
  )
    return;
  const deposits = rows.filter((r) => r.invoice_type === 'deposit').length;
  const linked = new Set(rows.map((r) => r.linked_invoice_id).filter(Boolean));
  if (
    linked.size !== rows.filter((r) => r.linked_invoice_id).length ||
    deposits > 1 ||
    invoices.some((i) => i.status !== 'void' && !linked.has(i.id))
  )
    return;
  for (const row of rows) {
    const invoice = invoiceForScheduleRow(row, invoices);
    if (
      row.linked_invoice_id &&
      (!invoice ||
        invoice.estimate_id !== estimate.id ||
        invoice.contractor_id !== estimate.contractor_id ||
        invoice.invoice_type !== row.invoice_type ||
        invoice.total_cents !== row.calculated_amount_cents ||
        (invoice.status === 'void' && invoice.amount_paid_cents))
    )
      return;
  }
  return rows.find((row) => canRequestScheduleInvoice(row, invoiceForScheduleRow(row, invoices), deposits));
}

export function workStep(row: WorkRecord, items: JobWorkItem[], billing: boolean) {
  const { job, draft, legacy, invoices } = row;
  const estimate = row.estimates[0];
  const display = (doc: Estimate | Invoice) => doc.status === 'draft' ? 'unsent'
    : !doc.homeowner_user_id && ['sent','viewed'].includes(doc.status) ? 'issued' : doc.status;
  const stage = job
    ? inspectionJobStatus(job) === 'draft' ? 'Planning' : inspectionJobStatusLabel(job)
    : draft || legacy
      ? 'Planning'
      : estimate
        ? 'Estimate · ' + display(estimate)
        : 'Invoice · ' + display(invoices[0]);
  const status = job && inspectionJobStatus(job);
  const completed = status === 'completed' || status === 'closed';
  const review = billing && invoices.some((i) => ['draft', 'partially_paid', 'overdue'].includes(i.status));
  const step = (
    label: string,
    action: 'draft' | 'job' | 'estimate' | 'convert' | 'schedule' | 'invoice' | 'review',
    attention = false,
  ) => ({ stage, label, action, attention: attention || review });
  if (row.unavailable) return step('Review unavailable link', 'review', true);
  if (draft || legacy) return step('Continue planning', 'draft');
  if (estimate?.status === 'draft') return step('Edit estimate', 'estimate');
  if (estimate?.status === 'accepted' && !job) return step('Start field work', 'convert', true);
  if (job && status !== 'cancelled') {
    const schedule = billing && estimate && nextScheduleRow(estimate, invoices);
    if (schedule && (completed || schedule.invoice_type !== 'final')) {
      const kind = schedule.invoice_type === 'total' ? '' : schedule.invoice_type + ' ';
      return step(
        'Review ' + kind + 'invoice · ' + formatMoney(schedule.calculated_amount_cents),
        'schedule',
        true,
      );
    }
    if (
      completed &&
      billing &&
      !estimate?.payment_schedule_items?.length &&
      items.some((i) => jobWorkItemCanInvoice(i) && !i.reserved_invoice_id && !i.invoiced_invoice_id)
    ) {
      return step('Review unbilled items', 'job', true);
    }
    if (status === 'completed' && billing && !items.length && !estimate?.payment_schedule_items?.length &&
      !invoices.some(i => i.status !== 'void')) return step('Review completed work for billing', 'job', true);
    if (!completed) return step('Continue job', 'job');
  }
  if (billing && invoices.some((i) => i.status === 'draft')) return step('Edit unsent invoice', 'invoice', true);
  if (review) return step('Review billing', 'review', true);
  return step(estimate?.status === 'sent' ? 'Awaiting customer response' : 'Review details', 'review');
}


// Item billing can only coexist with earlier invoices when every active bill
// is accounted for by reserved/invoiced work IDs. A schedule uses its own path.
export function canReviewItemBilling(row: WorkRecord, items: JobWorkItem[], invoices: Invoice[]) {
  const {job, estimates} = row;
  if (!job || row.unavailable || inspectionJobStatus(job) === 'cancelled' || estimates.length > 1) return false;
  const estimate = estimates[0];
  if (job.estimate_id && !estimate) return false;
  if (estimate && (estimate.id !== job.estimate_id || estimate.inspection_id !== job.id ||
      estimate.contractor_id !== job.contractor_id || estimate.status !== 'accepted' || estimate.payment_schedule_items?.length)) return false;
  if (items.some(i => i.inspection_id !== job.id || i.contractor_id !== job.contractor_id ||
      (jobWorkItemCanInvoice(i) && (i.reserved_invoice_id || i.invoiced_invoice_id)))) return false;
  const linked = invoices.filter(i => i.contractor_id === job.contractor_id &&
    (i.job_id === job.id || (job.estimate_id && i.estimate_id === job.estimate_id)));
  return items.some(jobWorkItemCanInvoice) && linked.every(invoice => {
    if (invoice.status === 'void') return invoice.amount_paid_cents === 0;
    return invoice.job_id === job.id && invoice.invoice_type === 'progress' && invoice.line_items?.length &&
      invoice.line_items.every(line => items.some(item => item.id === line.job_work_item_id &&
        (item.reserved_invoice_id === invoice.id || item.invoiced_invoice_id === invoice.id)));
  });
}

export function canBillApprovedScope(row: WorkRecord, invoices: Invoice[], items: JobWorkItem[]) {
  const [estimate] = row.estimates;
  return Boolean(!row.unavailable && row.estimates.length === 1 && estimate.status === 'accepted'
    && !estimate.payment_schedule_items?.length && estimate.line_items?.length
    && estimate.line_items.every(line => line.unit_price_cents != null)
    && (!row.job || inspectionJobStatus(row.job) !== 'cancelled')
    && !items.some(item => item.reserved_invoice_id || item.invoiced_invoice_id)
    && !invoices.some(i => (i.estimate_id === estimate.id || (row.job && i.job_id === row.job.id))
      && i.contractor_id === estimate.contractor_id && (i.status !== 'void' || i.amount_paid_cents)));
}

export function billingDifference(estimate: Estimate, invoice: Invoice) {
  if (estimate.status !== 'accepted' || invoice.estimate_id !== estimate.id
    || invoice.contractor_id !== estimate.contractor_id || invoice.status === 'void') return '';
  const schedule = estimate.payment_schedule_items?.find(item => item.linked_invoice_id === invoice.id);
  if (schedule) {
    if (invoice.total_cents !== schedule.calculated_amount_cents || invoice.invoice_type !== schedule.invoice_type)
      return 'This invoice differs from the approved payment schedule. Review before sending.';
    if (invoice.invoice_type !== 'total') return 'Scheduled portion of the approved estimate.';
  }
  const fields = (doc: Estimate | Invoice) => JSON.stringify((doc.line_items ?? [])
    .slice().sort((a,b) => a.sort_order - b.sort_order)
    .map(l => [l.line_type, l.line_title || l.description, l.customer_description || '', l.quantity, l.unit, l.unit_price_cents, l.labor_hours ?? 0]));
  const changes = [
    estimate.scope !== invoice.scope && 'scope',
    fields(estimate) !== fields(invoice) && 'line items',
    estimate.total_cents !== invoice.total_cents && 'total',
  ].filter(Boolean);
  return changes.length ? 'Different from the approved estimate: ' + changes.join(', ') + '. Review before sending.' : '';
}
