import type { Estimate, Invoice } from '../../types';
import type { WorkflowActivityTimelineEvent } from '../workflow/WorkflowActivityTimeline';

export function estimateActivityEvents(estimate: Estimate): WorkflowActivityTimelineEvent[] {
  // Send proof comes from the immutable workflow event. updated_at may
  // reflect an unrelated edit long after sending.
  if (estimate.status === 'accepted') {
    return [{
      id: `estimate-approved-${estimate.id}`,
      dedupeKey: `estimate_approved:${estimate.id}`,
      label: 'Estimate approved',
      timestamp: estimate.updated_at,
      detail: estimate.title,
      tone: 'emerald',
      icon: 'estimate',
    }];
  }
  if (estimate.status === 'declined') {
    return [{
      id: `estimate-declined-${estimate.id}`,
      dedupeKey: `estimate_declined:${estimate.id}`,
      label: 'Estimate declined',
      timestamp: estimate.updated_at,
      detail: estimate.title,
      tone: 'amber',
      icon: 'estimate',
    }];
  }
  return [];
}

export function invoiceActivityEvents(invoice: Invoice): WorkflowActivityTimelineEvent[] {
  const events: WorkflowActivityTimelineEvent[] = [];
  if (invoice.status === 'paid' && invoice.paid_at) {
    events.push({
      id: `invoice-paid-${invoice.id}`,
      dedupeKey: `invoice_paid:${invoice.id}`,
      label: 'Invoice marked paid',
      timestamp: invoice.paid_at,
      detail: invoice.title || invoice.invoice_number,
      tone: 'emerald',
      icon: 'invoice',
    });
  }
  if (invoice.status === 'void' && invoice.voided_at) {
    events.push({
      id: `invoice-voided-${invoice.id}`,
      dedupeKey: `invoice_voided:${invoice.id}`,
      label: 'Invoice voided',
      timestamp: invoice.voided_at,
      detail: invoice.title || invoice.invoice_number,
      tone: 'red',
      icon: 'invoice',
    });
  }
  return events;
}
