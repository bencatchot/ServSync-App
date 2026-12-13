import { canDeliver } from './finishPricing';
import { useState } from 'react';
import { formatMoney } from '../../utils/format';
import type { SharedDraftComposerDraft } from '../drafts/draftComposerTypes';
import { PricingSheet } from './PricingSheet';
import type { DocumentTools } from './PricingFields';
import { customerEstimate, customerInvoice, defaults, invoiceSettings, pricingError, type DocumentKind } from './pricingModel';

export type Review = {
  kind: DocumentKind; draft: SharedDraftComposerDraft; company: string; draftId: string;
  saveOnly: boolean; customer: string; property: string;
};
export type Consent = Review & { method: 'portal' | 'email' | 'link' | 'save'; email: string; days: number };

export function DeliveryReview({ review, tools, cancel, confirm }: {
  review: Review; tools: DocumentTools; cancel: () => void; confirm: (consent: Consent) => void;
}) {
  const { draft, kind, customer, property, saveOnly } = review;
  const local = draft.subject_type === 'local';
  const [method, setMethod] = useState<Consent['method']>(saveOnly ? 'save' : !local ? 'portal' : kind === 'estimate' ? 'email' : 'link');
  const [email, setEmail] = useState(() => local && kind === 'estimate'
    ? tools.locals.find(c => c.contractor_id === review.company && c.id === draft.local_contact_id)?.email ?? '' : '');
  const [days, setDays] = useState(30);
  const o = draft.pricingOptions ?? defaults;
  const doc = kind === 'estimate' ? customerEstimate(draft) : customerInvoice(draft);
  const pending = doc.line_items?.filter(l => l.unit_price_cents == null).length;
  const [acceptPending, setAcceptPending] = useState(false);
  const needsAcknowledgment = !saveOnly && Boolean(pending);
  const allowed = saveOnly || canDeliver(review, tools);
  const problem = pricingError(draft, kind);
  const input = 'mt-1 min-h-11 w-full rounded-xl border border-slate-300 p-2 text-base';
  const label = saveOnly ? 'Save ' + kind + ' draft' : method === 'link' ? 'Issue ' + kind + ' & create link' : 'Send ' + kind;
  return <PricingSheet title={saveOnly ? 'Review draft' : 'Review ' + kind} close={cancel}>
    <div className="space-y-4 text-sm text-slate-800">
      <div><h3 className="font-bold">{doc.title}</h3><p>{customer}</p><p>{property}</p></div>
      <div className="space-y-1 border-y py-3">
        <p>Subtotal {formatMoney(doc.subtotal_cents)}</p>
        {'invoice_type' in doc && <>
          <p>Discount {formatMoney(doc.discount_cents)} {doc.discount_reason}</p>
          {o.due && <p>Due date {o.due}</p>}
        </>}
        <p>Tax {formatMoney(doc.tax_cents ?? 0)}</p>
        <p className="font-bold">Total {formatMoney(doc.total_cents)}</p>
        {'payment_schedule_items' in doc && doc.payment_schedule_items?.map(row => <p key={row.id}>{row.label} · {formatMoney(row.calculated_amount_cents)} · {row.due_trigger}</p>)}
        {Boolean(pending) && <p className="text-amber-800">Price to be confirmed on {pending} item(s). These are excluded from the total.</p>}
      </div>
      {needsAcknowledgment && <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 size-4" checked={acceptPending} onChange={e => setAcceptPending(e.target.checked)}/>
        Send with the unpriced work excluded from the total
      </label>}
      {doc.notes && <p className="whitespace-pre-wrap break-words">Notes / exclusions · {doc.notes}</p>}
      <p className="whitespace-pre-wrap break-words">Terms · {doc.terms || 'None'}</p>
      {kind === 'estimate' && invoiceSettings(o) && <p className="text-amber-800">Invoice adjustments and due date will not be included or saved with the estimate.</p>}
      {kind === 'invoice' && o.schedule.explicit && <p className="text-amber-800">This invoices the full work. The estimate payment schedule will not be saved.</p>}
      {!saveOnly && allowed && <>
        {!local ? <p>Delivery · Connected customer portal for {customer}</p> : <>
          {kind === 'estimate' && <label className="block">Delivery method<select className={input} value={method} onChange={e => setMethod(e.target.value === 'email' ? 'email' : 'link')}>
            <option value="email">Email</option><option value="link">Secure link</option>
          </select></label>}
          {method === 'email' ? <label className="block">Recipient email<input className={input} type="email" maxLength={254} autoComplete="off" value={email} onChange={e => setEmail(e.target.value.trim())}/></label>
            : <p>Secure link for {customer}. Share it yourself. No email or text will be sent.</p>}
          <label className="block">Link expires in days<input type="number" min={1} max={90} className={input} value={days || ''} onChange={e => setDays(Number(e.target.value))}/></label>
        </>}
      </>}
      {!allowed && <p role="alert">Delivery unavailable. Check your access, customer and selected property.</p>}
      {problem && <p role="alert">{problem}</p>}
      <p>{saveOnly ? 'This keeps an unsent document in this job.' : 'This saves the document in this job before delivery.'}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 flex-1 rounded-xl bg-blue-600 px-3 font-bold text-white disabled:opacity-50"
          disabled={!allowed || (needsAcknowledgment && !acceptPending) || Boolean(problem) || (method === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || !Number.isInteger(days) || days < 1 || days > 90}
          onClick={() => confirm({ ...review, method, email, days })}>{label}</button>
        <button type="button" className="min-h-11 px-3 font-semibold" onClick={cancel}>Cancel</button>
      </div>
    </div>
  </PricingSheet>;
}
