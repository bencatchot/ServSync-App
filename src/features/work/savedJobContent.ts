import type { JobWorkItem } from '../../types';
import type { WorkRecord } from './workRecords';

// Never combine a quote with its invoices or make a new billable total from field work.
export function savedJobContent(row: WorkRecord, items: JobWorkItem[]) {
  if (row.unavailable) return null;
  if (row.job) {
    const job = row.job;
    return {
      scope: job.summary,
      lines: items.filter(i => i.inspection_id === job.id && i.contractor_id === job.contractor_id &&
        i.completion_status !== 'declined' && i.completion_status !== 'removed').map(i => ({
          id:i.id, title:i.title, quantity:i.quantity, unit:i.unit,
          price:i.billable && i.billing_status !== 'not_billable' ? i.unit_price_cents : null,
          nonBillable:!i.billable || i.billing_status === 'not_billable',
        })),
    };
  }
  const doc = row.estimates.length === 1 ? row.estimates[0]
    : !row.estimates.length && row.invoices.length === 1 ? row.invoices[0] : undefined;
  if (!doc) return null;
  return {
    scope:doc.scope,
    lines:[...(doc.line_items ?? [])].sort((a,b) => a.sort_order - b.sort_order).map(i => ({
      id:i.id, title:i.line_title || i.description, quantity:i.quantity, unit:i.unit,
      price:i.unit_price_cents, nonBillable:false,
    })),
  };
}
