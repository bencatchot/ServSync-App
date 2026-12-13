import type { PricingValidation } from './usePricingValidation';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import type { ContractorConnectedHomeowner, ContractorLocalContact } from '../../types';
import { formatMoney } from '../../utils/format';
import type { EstimatePaymentScheduleDraft } from '../estimates/paymentSchedule';
import { adjustments, defaults, invoiceSettings, writing, type PricingOptions } from './pricingModel';

export type DocumentTools = {
  reload: () => Promise<void>;
  renderSchedule: (schedule: EstimatePaymentScheduleDraft, update: Dispatch<SetStateAction<EstimatePaymentScheduleDraft>>, subtotal: number) => ReactNode;
  estimateSend: boolean; invoiceSend: boolean; billing: boolean;
  locals: ContractorLocalContact[]; connections: ContractorConnectedHomeowner[];
};

const input = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-normal text-slate-900 sm:text-sm';
export function PricingFields({ value = defaults, change, tools, subtotal, validation }: {
  validation: PricingValidation;
  value?: PricingOptions; change: (value: PricingOptions) => void; tools: DocumentTools; subtotal: number;
}) {
  const set = (updates: Partial<PricingOptions>) => change({ ...value, ...updates });
  const amounts = adjustments(subtotal, value);
  return <div className="space-y-3 rounded-xl bg-slate-100 p-3 text-sm font-semibold text-slate-700">
    <h3 className="text-sm font-bold text-slate-800">Optional customer details</h3>
    <div className="grid gap-3 md:grid-cols-2">
      <label>Notes / exclusions<textarea {...writing} className={input} rows={2} value={value.customerNotes}
        placeholder="Visible to the customer" onChange={e => set({customerNotes:e.target.value})}/></label>
      <label>Terms<textarea {...writing} className={input} rows={2} value={value.terms}
        placeholder="Customer payment or estimate terms" onChange={e => set({terms:e.target.value})}/></label>
    </div>
    <details className="rounded-xl border border-slate-300 bg-white px-3 py-2">
      <summary className="cursor-pointer py-2">Estimate payment schedule · {value.schedule.mode === 'default' ? 'Full invoice on completion' : value.schedule.mode === 'deposit_final' ? 'Deposit + final' : 'Custom'}</summary>
      {validation.note('scheduleType',validation.problem?.index)}
      {validation.note('scheduleAmount',validation.problem?.index)}
      {tools.renderSchedule(value.schedule, next => set({schedule: typeof next === 'function' ? next(value.schedule) : next}), subtotal)}
    </details>
    {tools.billing && <details className="rounded-xl border border-slate-300 bg-white px-3 py-2">
      <summary className="cursor-pointer py-2">Invoice tax, discount &amp; due date{invoiceSettings(value) && Number.isFinite(amounts.total) && ' · ' + formatMoney(amounts.total)}</summary>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Discount type<select className={input} value={value.discountType} onChange={e => set({ discountType: e.target.value === 'percentage' ? 'percentage' : 'amount' })}>
          <option value="amount">Amount ($)</option><option value="percentage">Percentage</option>
        </select></label>
        <label>Discount<input {...validation.bind('discount')} aria-label="Discount" className={input} inputMode="decimal" value={value.discount} onChange={e => set({discount:e.target.value})}/>{validation.note('discount')}</label>
        <label>Discount reason<input className={input} value={value.reason} onChange={e => set({reason:e.target.value})}/></label>
        <label>Tax (%)<input {...validation.bind('tax')} aria-label="Tax (%)" className={input} inputMode="decimal" value={value.tax} onChange={e => set({tax:e.target.value})}/>{validation.note('tax')}</label>
        <label>Due date<input className={input + ' min-w-0'} type="date" value={value.due} onChange={e => set({due:e.target.value})}/></label>
      </div>
    </details>}
  </div>;
}
