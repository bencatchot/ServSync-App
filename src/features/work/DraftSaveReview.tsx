import { formatMoney } from '../../utils/format';
import type { DraftReview } from './finishPricing';
import { customerEstimate, customerInvoice, pricingError } from './pricingModel';
import { PricingSheet } from './PricingSheet';

export function DraftSaveReview({ review, cancel, confirm }: {
  review: DraftReview;
  cancel: () => void;
  confirm: () => void;
}) {
  const { draft, kind, customer, property } = review;
  const doc = kind === 'estimate' ? customerEstimate(draft) : customerInvoice(draft);
  const pending = doc.line_items?.filter(line => line.unit_price_cents == null).length;
  const problem = pricingError(draft, kind);
  return <PricingSheet title={`Save ${kind} draft?`} close={cancel}>
    <div className="space-y-3 text-sm text-slate-800">
      <h3 className="text-lg font-bold">{doc.title}</h3>
      <p>{[customer, property].filter(Boolean).join(' · ')}</p>
      <p className="font-semibold">{pending ? 'Priced items' : 'Total'} {formatMoney(doc.total_cents)}</p>
      {!!pending && <p>Prices to confirm · {pending}</p>}
      {'payment_schedule_items' in doc && doc.payment_schedule_items?.map(row =>
        <p key={row.id}>{row.label} · {formatMoney(row.calculated_amount_cents)}</p>)}
      <p>This replaces the planning draft with an editable {kind} draft in this job. Nothing will be sent.</p>
      {problem && <p role="alert">{problem}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className="min-h-11 rounded-xl bg-blue-600 px-4 font-semibold text-white"
          disabled={!!problem} onClick={confirm}>Confirm and save draft</button>
        <button type="button" className="min-h-11 px-3 font-semibold" onClick={cancel}>Cancel</button>
      </div>
    </div>
  </PricingSheet>;
}
