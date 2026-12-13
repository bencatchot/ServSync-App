import type { Estimate, Invoice } from '../../types';
import type { WorkflowActivityTimelineEvent } from '../workflow/WorkflowActivityTimeline';

export function estimateActivityEvents(estimate: Estimate): WorkflowActivityTimelineEvent[] {
  if (estimate.status === 'sent') {
    return [{
      id: `estimate-sent-${estimate.id}`,
      dedupeKey: `estimate_sent:${estimate.id}`,
      label: 'Estimate sent',
      timestamp: estimate.updated_at,
      detail: estimate.title,
      tone: 'blue',
      icon: 'estimate',
    }];
  }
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
  if (invoice.issued_at && ['sent', 'viewed', 'overdue', 'partially_paid', 'paid', 'void'].includes(invoice.status)) {
    events.push({
      id: `invoice-sent-${invoice.id}`,
      dedupeKey: `invoice_sent:${invoice.id}`,
      label: 'Invoice sent',
      timestamp: invoice.issued_at,
      detail: invoice.title || invoice.invoice_number,
      tone: 'blue',
      icon: 'invoice',
    });
  }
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
