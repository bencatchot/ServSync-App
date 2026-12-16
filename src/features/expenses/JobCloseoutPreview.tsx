import { useEffect, useMemo, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scope } from './ledger';
import { jobPlanGateway, type PlanReply } from './jobPlanGateway';
import type { WorkRecord } from '../work/workRecords';
import { formatMoney } from '../../utils/format';
import { compareJobCloseout, hundredths, jobCloseoutFacts } from './jobCloseout';

const money = (value: number | null) => value === null ? 'Not available' : (value < 0 ? '-' : '') + formatMoney(Math.abs(value));
const hint = 'text-xs text-slate-600';

type PlanState = PlanReply | { kind:'loading' };
const fieldText = (n:number) => (n/100).toFixed(2).replace(/\.00$/, '');

export function JobCloseoutPreview({ row, recordedCosts, client, scope }: {
  row: WorkRecord; recordedCosts: number; client:SupabaseClient; scope:Scope;
}) {
  const [materials, setMaterials] = useState('');
  const [hours, setHours] = useState('');
  const [rate, setRate] = useState('');
  const [plan, setPlan] = useState<PlanState>({kind:'loading'});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [conflict, setConflict] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const {kind,id} = scope;
  const gateway = useMemo(() => jobPlanGateway(client,{kind,id}),[client,kind,id]);
  useEffect(() => {
    let live = true;
    void gateway.read().then(reply => {
      if (!live) return;
      setPlan(reply);
      if (reply.kind === 'plan') {
        setMaterials(fieldText(reply.costs.materialsCents));
        setHours(fieldText(reply.costs.laborHoursHundredths));
        setRate(fieldText(reply.costs.laborRateCents));
      } else {
        setMaterials('');
        setHours('');
        setRate('');
      }
    });
    return () => {live=false;};
  },[gateway,attempt]);
  const ready = plan.kind === 'plan' || plan.kind === 'empty';
  const materialsCents = hundredths(materials), laborHoursHundredths = hundredths(hours), laborRateCents = hundredths(rate);
  const valid = materialsCents !== null && laborHoursHundredths !== null && laborHoursHundredths <= 1000000
    && laborRateCents !== null;
  const dirty = plan.kind === 'empty' || (plan.kind === 'plan' &&
    (materialsCents !== plan.costs.materialsCents || laborHoursHundredths !== plan.costs.laborHoursHundredths ||
     laborRateCents !== plan.costs.laborRateCents));

  async function savePlan() {
    if (!ready || !valid || !dirty || saving || conflict) return;
    setSaving(true); setFeedback('');
    const response = await gateway.save({ materialsCents, laborHoursHundredths, laborRateCents },
      plan.kind === 'plan' ? plan.revision : 0);
    setSaving(false);
    if (response.kind === 'plan') {
      setPlan(response);
      setFeedback('Plan saved privately.');
    } else if (response.kind === 'conflict') {
      setConflict(true);
      setFeedback('The saved plan changed elsewhere. Reload it before saving again.');
    } else if (response.kind === 'unavailable') {
      setPlan(response);
      setMaterials(''); setHours(''); setRate('');
      setFeedback('This owner plan is unavailable.');
    } else {
      setFeedback('Plan not confirmed. Retry to check or save the same values.');
    }
  }
  function reload() {
    setPlan({kind:'loading'});
    setConflict(false);
    setFeedback('');
    setAttempt(n=>n+1);
  }
  const facts = jobCloseoutFacts(row);
  const result = compareJobCloseout(facts, recordedCosts, ready ? materials : '', ready ? hours : '', ready ? rate : '');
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
    {plan.kind==='loading' && <p className={hint} role="status">Loading private plan…</p>}
    {!ready && plan.kind!=='loading' && <p className={hint} role="status">Private plan unavailable. <button type="button" className="font-semibold text-blue-800" onClick={reload}>Retry plan</button></p>}
    {ready && <fieldset className="space-y-2 border-t border-blue-100 pt-3" disabled={saving}>

      <legend className="px-1 text-sm font-semibold">Planned costs</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {([
          ['Estimated materials ($)', materials, setMaterials], ['Estimated labor hours', hours, setHours],
          ['Internal labor cost per hour ($)', rate, setRate],
        ] as const).map(([label, value, set]) =>
          <label key={label} className="block space-y-1 text-sm font-medium">
            <span>{label}</span>
            <input type="text" inputMode="decimal" maxLength={10} value={value}
              aria-invalid={value !== '' && hundredths(value) === null}
              onChange={e => {set(e.target.value); if (!conflict) setFeedback('');}} className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-base" />
          </label>)}
      </div>
      <p className={hint}>Use your cost, not your customer billing rate. Enter 0 for costs that don’t apply. Save to keep this plan with the job.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!valid || !dirty || saving || conflict} onClick={()=>void savePlan()}
          className="min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white disabled:opacity-50">{saving?'Saving…':'Save private plan'}</button>
        {conflict && <button type="button" className="min-h-11 font-semibold text-blue-800" onClick={reload}>Reload saved plan</button>}
        {dirty && !saving && !conflict && <span className={hint}>Changes are not saved.</span>}
      </div>
      {feedback && <p className={hint} role="status">{feedback}</p>}
    </fieldset>}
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
