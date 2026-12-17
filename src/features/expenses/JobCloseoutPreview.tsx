import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scope } from './ledger';
import { jobPlanGateway, type PlanReply } from './jobPlanGateway';
import type { WorkRecord } from '../work/workRecords';
import { RecordedResults } from './JobClosing';
import { cash, compareJobCloseout, hundredths, jobCloseoutFacts } from './jobCloseout';

const hint = 'text-xs text-slate-600';

type PlanState = PlanReply | { kind:'loading' };
const fieldText = (n:number) => (n/100).toFixed(2).replace(/\.00$/, '');

export type JobPlanContext = Pick<WorkRecord, 'estimates' | 'invoices' | 'unavailable'> & { workingPrice?:number|null };

export function JobCloseoutPreview({ row, recordedCosts, client, scope, setBusy }: {
  setBusy:(busy:boolean)=>void;
  row: JobPlanContext; recordedCosts: number; client:SupabaseClient; scope:Scope;
}) {
  const [tried,setTried] = useState(false);
  const idPrefix = useId();
  const fields = useRef<HTMLFieldSetElement>(null);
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

  const inputs = [
    ['Materials ($)', materials, setMaterials, materialsCents],
    ['Labor hours', hours, setHours, laborHoursHundredths !== null && laborHoursHundredths <= 1000000 ? laborHoursHundredths : null],
    ['Business cost per hour ($)', rate, setRate, laborRateCents],
  ] as const;
  async function savePlan() {
    if (!valid) {
      setTried(true);
      fields.current?.querySelectorAll('input')[inputs.findIndex(field=>field[3]===null)]?.focus();
      return;
    }
    if (!ready || !valid || !dirty || saving || conflict) return;
    setSaving(true); setBusy(true); setFeedback('');
    const response = await gateway.save({ materialsCents, laborHoursHundredths, laborRateCents },
      plan.kind === 'plan' ? plan.revision : 0);
    setSaving(false); setBusy(false);
    if (response.kind === 'plan') {
      setPlan(response);
      setFeedback('Estimated costs saved privately.');
    } else if (response.kind === 'conflict') {
      setConflict(true);
      setFeedback('The saved plan changed elsewhere. Reload it before saving again.');
    } else if (response.kind === 'unavailable') {
      setPlan(response);
      setMaterials(''); setHours(''); setRate('');
      setFeedback('This owner plan is unavailable.');
    } else {
      setFeedback('Save not confirmed. Retry to check or save the same values.');
    }
  }
  function reload() {
    setPlan({kind:'loading'}); setTried(false);
    setConflict(false);
    setFeedback('');
    setAttempt(n=>n+1);
  }
  const facts = jobCloseoutFacts(row);
  const working = row.workingPrice !== undefined;
  const quote = working ? row.workingPrice ?? null : facts.quote;
  const result = compareJobCloseout({...facts,quote}, recordedCosts, ready && valid ? materials : '', hours, rate);
  const basis = working ? 'Working price before tax' : facts.quoteStatus === 'draft' ? 'Unsent estimate before tax'
    : facts.quoteStatus === 'accepted' ? 'Accepted estimate before tax' : 'Estimate before tax';
  return <section aria-label="Job costs and profit" className="col-span-full w-full min-w-0 space-y-3 rounded-xl border border-blue-200 bg-white p-3 text-slate-900 sm:p-4">
    <p className={hint}>Owner only · Your estimates stay off customer documents and don’t create expenses.</p>
    {plan.kind==='loading' && <p role="status">Loading estimated costs…</p>}
    {!ready && plan.kind!=='loading' && <p role="status">Estimated costs unavailable. <button type="button" className="font-semibold text-blue-800" onClick={reload}>Retry plan</button></p>}
    {ready && <fieldset ref={fields} className="min-w-0 space-y-3" disabled={saving}>
      <legend className="font-bold">Estimated job costs</legend>
      <p className="text-sm">Enter all three to save. Use 0 for none. Use what an hour of labor costs your business, excluding any markup you charge.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {inputs.map(([label,value,set,parsed],i)=>{
          const invalid = (tried || value!=='') && parsed===null;
          const field = idPrefix+'-'+i;
          return <div key={field} className="flex min-w-0 flex-col">
            <label htmlFor={field} className="mb-1 grow text-sm font-semibold">{label}</label>
            <input id={field} type="text" inputMode="decimal" maxLength={10} value={value} aria-required="true"
              aria-invalid={invalid} aria-describedby={invalid ? field+'-error' : undefined}
              onChange={e=>{set(e.target.value); if (!conflict) setFeedback('');}}
              className="min-h-11 w-full rounded-lg border border-slate-400 bg-white px-2 text-base aria-invalid:border-red-700" />
            {invalid && <p className="text-xs font-medium text-red-800" id={field+'-error'}>
              {!value.trim()?'Required. Enter 0 for none.':i===1?'Enter 0–10,000 hours with up to two decimals.':'Enter $0–9,999,999.99 with up to two decimals.'}</p>}
          </div>;
        })}
      </div>
      <dl className="space-y-1 rounded-xl bg-blue-50 p-3 text-sm">
        <div className="flex justify-between gap-2"><dt>{basis}</dt><dd>{cash(quote)}</dd></div>
        <div className="flex justify-between gap-2"><dt>Materials + labor</dt><dd>{cash(result.planned)}</dd></div>
        <div className="flex flex-wrap justify-between gap-x-2 font-bold text-blue-950"><dt>Projected gross profit</dt><dd>{cash(result.projectedMargin)}</dd></div>
      </dl>
      {quote===null && <p className={hint}>A fully priced scope or estimate is needed to project profit.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!dirty || saving || conflict} onClick={()=>void savePlan()}
          className="min-h-11 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white disabled:opacity-60">
          {saving?'Saving…':!dirty?'Estimated costs saved':feedback && !conflict?'Retry save':'Save estimated costs'}</button>
        {conflict && <button type="button" className="min-h-11 font-semibold text-blue-800" onClick={reload}>Reload saved plan</button>}
        {dirty && !saving && !feedback && <span className={hint}>{!materials && !hours && !rate?'No costs estimated yet.':'Unsaved changes'}</span>}
      </div>
      {feedback && <p className={hint} role="status">{feedback}</p>}
    </fieldset>}
    <RecordedResults row={row} costs={recordedCosts}/>
    <p className={hint}>Use Add expense to record actual costs, including labor, once. Estimates are separate.</p>
  </section>;
}
