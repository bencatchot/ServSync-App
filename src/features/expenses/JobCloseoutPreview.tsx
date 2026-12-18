import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scope } from './ledger';
import { RoadMileage } from './RoadMileage';
import { TravelDefaults, type Defaults } from './TravelDefaults';
import { TravelFields } from './TravelFields';
import { blankTravel, plannedTravel, travelInputs } from './plannedTravel';
import { jobPlanGateway, sameTravel, type PlanReply } from './jobPlanGateway';
import { RecordedResults } from './JobClosing';
import { cash, compareJobCloseout, hundredths, recordedJobResults, type JobPlanContext } from './jobCloseout';

const hint = 'text-xs text-slate-600';

type PlanState = PlanReply | { kind:'loading' };
const fieldText = (n:number) => (n/100).toFixed(2).replace(/\.00$/, '');

export function JobCloseoutPreview({ row, recordedCosts, client, scope, setBusy, expense, onDirty }: {
  onDirty:(changed:boolean)=>void;
  expense:(add:boolean)=>void;
  setBusy:(busy:boolean)=>void;
  row: JobPlanContext; recordedCosts: number; client:SupabaseClient; scope:Scope;
}) {
  const [tried,setTried] = useState(false);
  const idPrefix = useId();
  const fields = useRef<HTMLFieldSetElement>(null);
  const [materials, setMaterials] = useState('');
  const [hours, setHours] = useState('');
  const [rate, setRate] = useState('');
  const [travel,setTravel] = useState(blankTravel);
  const [defaults,setDefaults]=useState<Defaults|null>(null);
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
      if ((reply.kind==='plan'||reply.kind==='empty') && reply.travel!==undefined)
        setTravel(travelInputs(reply.travel));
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
  const facts = recordedJobResults(row, recordedCosts);
  const result = compareJobCloseout(facts, recordedCosts, ready && valid ? materials : '', hours, rate);
  const preview = plannedTravel(travel,result.planned,facts.quote);
  const persistent = ready && plan.travel!==undefined;
  // Display a starting suggestion only. It must not make an empty plan incomplete
  // or change a saved numeric snapshot. Any job edit takes precedence.
  const suggested=plan.kind==='empty' && travel===blankTravel && defaults?.rateMills!=null;
  const displayed=useMemo<typeof travel>(()=>suggested && defaults?.rateMills!=null
    ? {...travel,mode:'trips',rate:String(defaults.rateMills/1000)} : travel,[suggested,defaults,travel]);
  const temporary = !persistent && preview.entered;
  const dirty = plan.kind === 'empty' || (plan.kind === 'plan' &&
    (materialsCents !== plan.costs.materialsCents || laborHoursHundredths !== plan.costs.laborHoursHundredths ||
     laborRateCents !== plan.costs.laborRateCents ||
     (plan.travel!==undefined && (Boolean(preview.issue) || !sameTravel(plan.travel,preview.travel)))));

  const changed=dirty && (plan.kind==='plan' || !!(materials||hours||rate||preview.entered));
  useEffect(()=>onDirty(changed),[changed,onDirty]);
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
    if (!ready || !valid || !dirty || saving || conflict || (persistent && preview.issue)) return;
    setSaving(true); setBusy(true); setFeedback('');
    const response = await gateway.save({ materialsCents, laborHoursHundredths, laborRateCents },
      plan.kind === 'plan' ? plan.revision : 0, persistent ? preview.travel : undefined);
    setSaving(false); setBusy(false);
    if (response.kind === 'plan') {
      setPlan(response);
      setFeedback(temporary ? 'Materials and labor saved. Mileage is still a preview.' : 'Estimated costs saved privately.');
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
  function updateTravel(next:typeof travel){
    setTravel(next);
    if(!conflict && !dirty)setFeedback('');
  }
  function reload() {
    setPlan({kind:'loading'}); setTried(false);
    setConflict(false);
    setFeedback('');
    setAttempt(n=>n+1);
  }
  return <section aria-label="Job costs and profit" className="w-full min-w-0 space-y-3 bg-white p-3 text-slate-900 sm:p-4">
    <div className="rounded-xl bg-blue-50 p-3 text-blue-950 sm:p-4">
      <div className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold">
        <span>Owner only · Before tax</span>
        <span>{saving?'Saving…':temporary?'Preview only':plan.kind==='plan'&&!dirty?'Saved plan':plan.kind==='plan'?'Unsaved changes':'Estimate'}</span>
      </div>
      <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-2 font-bold">
        <h4>Projected profit</h4><span className="text-2xl tabular-nums">{cash(preview.margin)}</span>
      </div>
      <dl className="mt-2 space-y-1 border-t border-blue-200 pt-2 text-sm tabular-nums">
        <div className="flex justify-between gap-2"><dt>{facts.basis} before tax</dt><dd>{cash(facts.quote)}</dd></div>
        <div className="flex justify-between gap-2"><dt>− Materials &amp; labor</dt><dd>{cash(result.planned)}</dd></div>
        <div className="flex justify-between gap-2"><dt>− Travel</dt><dd>{preview.entered?cash(preview.trip):'Not entered'}</dd></div>
      </dl>
      <p className="mt-2 text-xs">{facts.quote===null?'Add a full price to calculate projected profit.':
        preview.margin===null?'Complete planned costs below. Use 0 for known zero costs.':
        preview.entered?'Based on planned costs only.':'Travel is excluded until entered.'}</p>
    </div>
    <details className="rounded-xl border border-slate-200 px-3 open:pb-3">
      <summary className="cursor-pointer py-3 text-sm font-semibold">
        Planned materials, labor &amp; mileage{temporary ? ' · Preview only' : plan.kind==='plan' && !dirty ? ' · Saved' : ' · Optional'}
      </summary>

      {plan.kind==='loading' && <p role="status">Loading estimated costs…</p>}
      {!ready && plan.kind!=='loading' && <p role="status">Estimated costs unavailable. <button type="button" className="font-semibold text-blue-800" onClick={reload}>Retry plan</button></p>}
      {ready && <fieldset ref={fields} className="min-w-0 space-y-3" disabled={saving}>
        <legend className="sr-only">Estimated job costs</legend>
        <p className="text-sm">Enter all three to save. Use 0 for none and your own labor cost per hour.</p>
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
        <TravelFields input={displayed} result={preview} persistent={persistent}
          change={updateTravel} routing={<>
            {persistent && <TravelDefaults key={kind+id} client={client} scope={scope} disabled={saving} onChange={setDefaults}/>}
            {row.routeProperty && scope.kind==='draft' &&
            <RoadMileage key={[scope.id,row.routeProperty.customer,row.routeProperty.property].join(':')}
              client={client} draft={scope.id} site={row.routeProperty} defaultBase={defaults?.base??''} input={displayed} change={updateTravel} saving={saving}/>}
          </>}/>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 p-3 text-sm font-semibold">
          <span>Total planned costs</span><span>{cash(preview.total)}</span>
        </div>
        {preview.entered && !valid && <p className={hint}>{!materials && !hours && !rate
          ? 'Materials and labor not entered.' : 'Complete the materials and labor fields.'} Enter 0 for known zero costs to see the full projection.</p>}
        {facts.quote===null && <p className={hint}>A fully priced scope or estimate is needed to project profit.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!dirty || saving || conflict || Boolean(persistent && preview.issue)} onClick={()=>void savePlan()}
            className="min-h-11 w-full rounded-lg bg-blue-700 sm:w-auto px-3 text-sm font-semibold text-white disabled:opacity-60">
            {saving?'Saving…':temporary ? (dirty?'Save materials and labor only':'Materials and labor saved')
            :!dirty?'Estimated costs saved':feedback && !conflict?'Retry save':'Save estimated costs'}</button>
          {conflict && <button type="button" className="min-h-11 font-semibold text-blue-800" onClick={reload}>Reload saved plan</button>}
          {dirty && !saving && !feedback && <span className={hint}>{!materials && !hours && !rate?'Materials and labor are blank.':'Unsaved changes'}</span>}
        </div>
        {feedback && <p className={hint} role="status">{feedback}</p>}
      </fieldset>}
    </details>
    <RecordedResults result={facts} expense={expense}/>
  </section>;
}
