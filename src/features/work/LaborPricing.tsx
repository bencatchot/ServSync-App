import { useState } from 'react';
import { Check } from 'lucide-react';
import { formatMoney } from '../../utils/format';
import type { SharedDraftComposerDraft as Draft } from '../drafts/draftComposerTypes';
import { workComposerDraftFinancialBreakdown } from '../work-composer/workComposerDrafts';
import { PricingSheet } from './PricingSheet';
import { laborInputIssue } from './pricingModel';
import type { PricingValidation } from './usePricingValidation';
import { outline } from './JobDocument';

export function LaborPricing({
  draft,
  apply,
  close,
  validation,
}: {
  draft: Draft;
  apply: (draft: Draft) => void;
  close: () => void;
  validation: PricingValidation;
}) {
  const [mode, setMode] = useState(draft.labor_mode);
  const [rate, setRate] = useState(draft.labor_rate);
  const [hours, setHours] = useState(draft.job_labor_hours);
  const next = { ...draft, labor_mode: mode, labor_rate: rate, job_labor_hours: hours };
  const issue = laborInputIssue(next);
  const totals = workComposerDraftFinancialBreakdown(next);
  const whole = mode === 'job_total';
  const input = 'mt-1 min-h-12 w-full rounded-lg border border-slate-400 px-3 pr-9 text-base font-normal';
  return (
    <PricingSheet title="Labor pricing" close={close}>
      <div className="space-y-5 text-sm">
        <p className="text-slate-600">Set what the customer pays for labor.</p>
        <fieldset>
          <legend className="font-semibold">Where do you enter hours?</legend>
          <div className="mt-2 grid grid-cols-2 rounded-xl border bg-slate-100 p-1">
            {(['job_total', 'line_specific'] as const).map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={mode === key}
                onClick={() => setMode(key)}
                className="flex min-h-11 items-center justify-center gap-1 rounded-lg font-semibold text-[#223d67] aria-pressed:bg-white aria-pressed:text-blue-700 aria-pressed:ring-1 aria-pressed:ring-blue-300"
              >
                {mode === key && <Check size={15} />}
                {key === 'job_total' ? 'Whole job' : 'By line item'}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-[1fr_1.35fr] gap-3">
          {whole || issue?.field === 'jobHours' ? (
            <label className="relative font-semibold">
              Hours
              <input
                className={input}
                inputMode="decimal"
                value={hours}
                {...(hours === draft.job_labor_hours && validation.bind('jobHours'))}
                aria-label="Job total labor hours"
                data-testid="durable-draft-job-labor-hours"
                onChange={(e) => setHours(e.target.value)}
              />
              <span className="absolute right-3 top-10 font-normal text-slate-500">hr</span>
            </label>
          ) : (
            <div className="font-semibold">
              Line hours<p className="mt-4 text-base">{totals.laborHours} hr</p>
            </div>
          )}
          <label className="relative font-semibold">
            Customer rate
            <input
              className={input}
              inputMode="decimal"
              value={rate}
              {...(rate === draft.labor_rate && validation.bind('rate'))}
              aria-label="Job labor rate"
              data-testid="durable-draft-labor-rate"
              onChange={(e) => setRate(e.target.value)}
            />
            <span className="absolute right-3 top-10 font-normal text-slate-500">/hr</span>
          </label>
        </div>
        {!whole && <p>Open Details on a Material or Service / Other line to enter hours. All use this rate.</p>}
        {validation.problem?.field === 'rate' && rate === draft.labor_rate && validation.note('rate')}
        {validation.problem?.field === 'jobHours' &&
          hours === draft.job_labor_hours &&
          validation.note('jobHours')}
        {issue &&
          (issue.field !== validation.problem?.field ||
            (issue.field === 'rate' ? rate !== draft.labor_rate : hours !== draft.job_labor_hours)) && (
            <p role="alert" className="text-red-800">
              {issue.message}
            </p>
          )}
        <div className="flex justify-between rounded-xl bg-blue-50 p-4 font-semibold text-blue-800">
          Labor charge
          <strong className="text-lg">
            {issue || totals.missingLaborRate
              ? 'Rate or hours needed'
              : !rate.trim() || (whole && !hours.trim())
                ? '—'
                : formatMoney(totals.schemaLaborTotalCents)}
          </strong>
        </div>
        {totals.missingLaborRate && (
          <p className="text-amber-800">Add a rate before previewing. Enter 0 for included labor.</p>
        )}
        {totals.laborLineTotalCents > 0 && (
          <p>Priced Labor lines add {formatMoney(totals.laborLineTotalCents)} separately.</p>
        )}
        <p className="text-slate-600">One rate applies to this job. Your business cost is separate.</p>
        <div className="grid grid-cols-[1fr_1.5fr] gap-3">
          <button type="button" className={outline} onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!!issue}
            className="min-h-11 rounded-[10px] bg-[#005fd6] font-semibold text-white disabled:opacity-50"
            onClick={() => {
              apply(next);
              close();
            }}
          >
            Apply pricing
          </button>
        </div>
      </div>
    </PricingSheet>
  );
}
