import { useMemo, type Dispatch, type SetStateAction } from 'react';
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

export type PortalRefresh = {
  estimate: string;
  invoice: string;
  apply: (previous: Estimate | Invoice, latest: Estimate | Invoice) => void;
};

// Only replace the saved snapshot we observed. Leave any newer request,
// the selected job and local editor state alone.
export function usePortalRefresh(estimate: string, invoice: string,
  setEstimates: Dispatch<SetStateAction<Estimate[]>>, setInvoices: Dispatch<SetStateAction<Invoice[]>>) {
  return useMemo<PortalRefresh>(() => ({
    estimate, invoice,
    apply(previous, latest) {
      if ('invoice_type' in latest) {
        setInvoices(rows => rows.map(row => row === previous ? latest : row));
      } else {
        setEstimates(rows => rows.map(row => row === previous ? latest : row));
      }
    },
  }), [estimate, invoice, setEstimates, setInvoices]);
}
