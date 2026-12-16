import { useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import type { WorkRecord } from '../work/workRecords';
import { formatMoney } from '../../utils/format';
import { compareJobCloseout, hundredths, jobCloseoutFacts } from './jobCloseout';

const money = (value: number | null) => value === null ? 'Not available' : (value < 0 ? '-' : '') + formatMoney(Math.abs(value));
const hint = 'text-xs text-slate-600';

export function JobCloseoutPreview({ row, recordedCosts }: { row: WorkRecord; recordedCosts: number }) {
  const [materials, setMaterials] = useState('');
  const [hours, setHours] = useState('');
  const [rate, setRate] = useState('');
  const facts = jobCloseoutFacts(row);
  const result = compareJobCloseout(facts, recordedCosts, materials, hours, rate);
  const quoteLabel = facts.quoteStatus === 'draft' ? 'Unsent estimate, before tax'
    : facts.quoteStatus === 'accepted' ? 'Accepted estimate, before tax' : 'Estimate, before tax';
  return <section aria-label="Job closeout preview" className="mb-4 space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
    <div>
      <h3 className="flex items-center gap-2 text-lg font-bold text-slate-950"><LockKeyhole size={16} aria-hidden />Job closeout</h3>
      <p className={hint}>Owner only · Preview. Nothing here changes the quote, invoices, or expenses.</p>
    </div>
    <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-3">
      {[[quoteLabel, money(facts.quote)], ['Recorded collections (includes tax)', money(facts.collected)],
        ['Recorded direct costs', money(result.actual)]].map(([label, value]) =>
        <div key={label}><dt className={hint}>{label}</dt><dd className="text-base font-semibold tabular-nums">{value}</dd></div>)}
    </dl>
    <fieldset className="space-y-2 border-t border-blue-100 pt-3">
      <legend className="px-1 text-sm font-semibold">Planned costs (not saved)</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {([
          ['Estimated materials ($)', materials, setMaterials], ['Estimated labor hours', hours, setHours],
          ['Internal labor cost per hour ($)', rate, setRate],
        ] as const).map(([label, value, set]) =>
          <label key={label} className="block space-y-1 text-sm font-medium">
            <span>{label}</span>
            <input type="text" inputMode="decimal" maxLength={10} value={value}
              aria-invalid={value !== '' && hundredths(value) === null}
              onChange={e => set(e.target.value)} className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-base" />
          </label>)}
      </div>
      <p className={hint}>Use your cost, not your customer billing rate. Enter 0 for a planned cost that doesn’t apply. Entries reset when you leave this job.</p>
    </fieldset>
    <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
      {[
        ['Planned materials + labor', money(result.planned)],
        ['Projected margin (estimate less planned costs)', money(result.projectedMargin)],
        ['Cost variance (recorded less planned)', money(result.costVariance)],
        ['Collections less recorded direct costs', money(result.collectedLessCosts)],
      ].map(([label, value]) => <div key={label}><dt className={hint}>{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
    </dl>
    <p className={hint}>Recorded costs come from Expenses only. Record incurred labor there once, if applicable. These figures are to date, not net profit; missing labor, overhead, or other costs can change the result.</p>
    {facts.collected !== null && facts.collectedWithoutTax === null &&
      <p className={hint}>Collections less costs is unavailable while tax-inclusive payments cannot be separated reliably.</p>}
  </section>;
}
