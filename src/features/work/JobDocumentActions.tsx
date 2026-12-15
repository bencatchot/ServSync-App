import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContractorLocalContact, Estimate, Invoice } from '../../types';
import { formatMoney } from '../../utils/format';
import { InvoicePaymentSummary } from '../invoices/InvoicePaymentSummary';
import { LocalInvoiceDeliveryPanel } from '../invoices/LocalInvoiceDeliveryPanel';
import { LocalEstimateDeliveryPanel } from '../estimates/LocalEstimateDeliveryPanel';
import { sortedEstimatePaymentScheduleRows } from '../estimates/paymentSchedule';

export type JobDocumentControls = {
  payment?: (invoice:Invoice)=>void;
  paymentBusy: boolean;
  reload: () => Promise<void>;
  estimateDisabled: string;
  invoiceDisabled: string;
};

export function JobDocumentActions({client,doc,local,company,controls,disabled}:{
  client: SupabaseClient;
  doc: Estimate | Invoice;
  local?: ContractorLocalContact;
  company: string;
  controls?: JobDocumentControls;
  disabled: boolean;
}) {
  const [delivery,setDelivery] = useState(false);
  if (doc.contractor_id !== company) return null;
  const invoice = 'invoice_type' in doc;
  const contact = !doc.homeowner_user_id && doc.local_home_id && local?.contractor_id === company &&
    local.id === doc.local_contact_id ? local : undefined;
  const lines = [...(doc.line_items ?? [])].sort((a,b)=>a.sort_order-b.sort_order);
  const schedule = invoice ? [] : sortedEstimatePaymentScheduleRows(doc);
  const payment = controls?.payment;
  return <div className="space-y-2">
    {invoice && controls && <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <InvoicePaymentSummary invoice={doc}/>
      {payment && ['draft','sent','viewed','overdue','partially_paid','paid'].includes(doc.status) &&
        <button type="button" className="min-h-11 rounded-xl border border-blue-200 px-3 text-sm font-semibold text-blue-700 disabled:opacity-50"
          disabled={disabled || controls.paymentBusy} onClick={()=>payment(doc)}>
          {doc.status==='paid' ? 'Payment history' : doc.status==='draft' ? 'Mark Paid' : 'Record payment'}
        </button>}
    </div>}
    <details className="rounded-xl bg-slate-50 px-3 text-sm text-slate-800">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">{invoice ? 'Invoice details' : 'Estimate details'}</summary>
      <div className="space-y-2 break-words pb-3">
        {doc.scope && <p className="whitespace-pre-line">{doc.scope}</p>}
        {lines.map(line=><div key={line.id} className="flex flex-wrap justify-between gap-1 border-t pt-2">
          <span>{line.line_title || line.description}</span>
          <span>{line.quantity} {line.unit} · {line.unit_price_cents == null ? 'Price to be confirmed' : formatMoney(line.unit_price_cents)+' each'}</span>
        </div>)}
        {doc.notes && <p className="whitespace-pre-line">{doc.notes}</p>}
        {doc.terms && <p className="whitespace-pre-line">{doc.terms}</p>}
        {!!schedule.length && controls && <div className="space-y-1 border-t pt-2">
          <h4 className="font-bold">Payment schedule</h4>
          {schedule.filter(row=>row.estimate_id===doc.id).map(row=><p key={row.id}>
            {row.label || row.invoice_type} · {formatMoney(row.calculated_amount_cents)} {row.due_trigger}
          </p>)}
        </div>}
        {invoice && controls && <InvoicePaymentSummary invoice={doc} variant="detail"/>}
      </div>
    </details>
    {contact && controls && !disabled && doc.status!=='void' && doc.status!=='revised' &&
      <details onToggle={event=>setDelivery(event.currentTarget.open)} className="text-sm">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold text-blue-700">Delivery options</summary>
        {delivery && (invoice
          ? <LocalInvoiceDeliveryPanel client={client} invoice={doc} localContact={contact} canManage
              disabledReason={controls.invoiceDisabled} onInvoiceChanged={controls.reload}/>
          : <LocalEstimateDeliveryPanel client={client} estimate={doc} localContact={contact} canManage
              disabledReason={controls.estimateDisabled} onEstimateChanged={controls.reload}/>)}
      </details>}
  </div>;
}
