import { ArrowLeft, ChevronRight, Hammer, Route } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scope } from './ledger';
import { CalculatedMileage } from './CalculatedMileage';
import { RoadMileage } from './RoadMileage';
import { TravelDefaults, type Defaults } from './TravelDefaults';
import { TravelFields } from './TravelFields';
import { blankTravel, plannedTravel, travelInputs } from './plannedTravel';
import { jobPlanGateway, sameTravel, type PlanReply } from './jobPlanGateway';
import { RecordedResults } from './JobClosing';
import { cash, compareJobCloseout, hundredths, recordedJobResults, type JobPlanContext } from './jobCloseout';

type View = 'summary' | 'labor' | 'manual' | 'route';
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
  const [view, setView] = useState<View>('summary');
  const origin = useRef<HTMLButtonElement | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const focusInvalid = useRef<HTMLInputElement | null>(null);
  const home = view==='summary';
  const routing = view==='route';
  const mileage = routing || view==='manual';
  const [suppliers,setSuppliers]=useState(false);
  const [distance,setDistance]=useState<number|null>(null);
  const [starting,setStarting]=useState<string>();
  const [editingStart,setEditingStart]=useState(false);
  const [routeRate,setRouteRate]=useState<string>();
  const hasRoute = !!row.routeProperty && scope.kind==='draft';
  function enter(next:View, button:HTMLButtonElement) {
    origin.current=button;setSuppliers(false);
    if(next==='route'){
      setDistance(null);setRouteRate(undefined);setEditingStart(false);
      if(!conflict)setFeedback('');
    }
    setView(next);
  }
  useLayoutEffect(()=>{
    const target=focusInvalid.current ?? (home ? origin.current : back.current);
    focusInvalid.current=null;
    const dialog=target?.closest('dialog');
    if(!dialog?.open || !target)return;
    dialog.scrollTop=0;
    target.focus({preventScroll:true});
    if(target.getBoundingClientRect().bottom>dialog.getBoundingClientRect().bottom)
      target.scrollIntoView({block:'nearest'});
  },[view,home]);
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
      if (reply.kind === 'plan' && reply.costs) {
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

  const persistent = ready && plan.travel!==undefined;
  // Display a starting suggestion only. It must not make an empty plan incomplete
  // or change a saved numeric snapshot. Any job edit takes precedence.
  const suggested=plan.kind==='empty' && travel===blankTravel && defaults?.rateMills!=null;
  const displayed=useMemo<typeof travel>(()=>suggested && defaults?.rateMills!=null
    ? {...travel,mode:'trips',rate:String(defaults.rateMills/1000)} : travel,[suggested,defaults,travel]);
  const base=starting??defaults?.base??'';
  const routeInput:typeof travel={...blankTravel,total:distance===null?'':String(distance/100),
    rate:routeRate??displayed.rate};
  const candidate=routing?routeInput:travel;
  const costs=plan.kind==='plan'?plan.costs:null;
  const blank=!materials && !hours && !rate;
  const plannedBase=ready && (valid || (blank && !costs)) ? result.planned : 'incomplete';
  const preview=plannedTravel(ready ? candidate : blankTravel,plannedBase,facts.quote);
  const temporary = !persistent && preview.entered;
  const mileageNote='Mileage only. Materials and labor not entered.';
  const onlyMiles=persistent && plan.travelOnly && blank && !costs && !!(preview.travel || plan.travel);
  const routeReady=!routing || (distance!==null && !!preview.travel && !!row.routeProperty);
  const needsCosts=routing && routeReady && !valid && !onlyMiles;
  const dirty=plan.kind==='empty' || (plan.kind==='plan' &&
    (materialsCents !== (costs?.materialsCents??null) || laborHoursHundredths !== (costs?.laborHoursHundredths??null) ||
     laborRateCents !== (costs?.laborRateCents??null) || (!costs && !blank) ||
     (plan.travel!==undefined && (Boolean(preview.issue) || !sameTravel(plan.travel,preview.travel)))));
  // A route is a proposal until Save. Never replace existing manual miles or
  // a multi-visit plan just because the owner opened the map.
  useLayoutEffect(()=>{
    if(!routing)return;
    const dialog=back.current?.closest('dialog');
    const close=()=>{setView('summary');setSuppliers(false);setDistance(null);setStarting(undefined);};
    dialog?.addEventListener('close',close);
    return ()=>dialog?.removeEventListener('close',close);
  },[routing]);
  const changed=dirty && !routing && (plan.kind==='plan' || !!(materials||hours||rate||preview.entered));
  useEffect(()=>onDirty(changed),[changed,onDirty]);
  const inputs = [
    ['Materials ($)', materials, setMaterials, materialsCents],
    ['Labor hours', hours, setHours, laborHoursHundredths !== null && laborHoursHundredths <= 1000000 ? laborHoursHundredths : null],
    ['Business cost per hour ($)', rate, setRate, laborRateCents],
  ] as const;
  async function savePlan() {
    if(!routeReady || suppliers)return;
    if (!valid && !onlyMiles) {
      if(routing){setTravel(routeInput);setFeedback('Route miles filled in. Complete your cost plan below to save.');}
      setTried(true);
      const first=fields.current?.querySelectorAll('input')[inputs.findIndex(field=>field[3]===null)];
      if (view==='labor') first?.focus();
      else {
        focusInvalid.current=first??null;
        setView('labor');
      }
      return;
    }
    if (!ready || !dirty || saving || conflict || (persistent && preview.issue)) return;
    setSaving(true); setBusy(true); setFeedback('');
    const response = await gateway.save(valid ? { materialsCents, laborHoursHundredths, laborRateCents } : null,
      plan.kind === 'plan' ? plan.revision : 0, persistent ? preview.travel : undefined);
    setSaving(false); setBusy(false);
    if (response.kind === 'plan') {
      setPlan(response);
      if(routing){setTravel(routeInput);setFeedback('Route miles filled in. Complete your cost plan below to save.');}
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
    if(!conflict)setFeedback('');
  }
  function reload() {
    setPlan({kind:'loading'}); setTried(false);
    setConflict(false);
    setFeedback('');
    setAttempt(n=>n+1);
  }
  return <section aria-label="Job costs and profit" className="w-full min-w-0 space-y-3 bg-white p-3 text-slate-900 sm:p-4">
    {!home && <div className="flex items-center justify-between gap-2">
      <button ref={back} type="button" onClick={()=>{setSuppliers(false);setView('summary');}}
        className="flex min-h-11 items-center gap-1 rounded-lg pr-2 text-sm font-semibold text-blue-800">
        <ArrowLeft size={17} aria-hidden/> Back to costs
      </button>
      <h4 className="text-right font-bold">{mileage?'Mileage':'Labor & materials'}</h4>
    </div>}
    <div hidden={routing} className="rounded-xl bg-blue-50 p-3 text-blue-950">
      <div className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold">
        <span>Owner only · Before tax</span>
        <span>{saving?'Saving…':temporary?'Preview only':plan.kind==='plan'&&!dirty?'Saved plan':plan.kind==='plan'?'Unsaved changes':'Estimate'}</span>
      </div>
      <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-2 font-bold">
        <h4>Projected profit</h4><span className="text-2xl tabular-nums">{cash(preview.margin)}</span>
      </div>
      {!home && preview.mileageOnly && <p className="mt-1 text-xs">{mileageNote}</p>}
      {home && <>
        <dl className="mt-2 space-y-1 border-t border-blue-200 pt-2 text-sm tabular-nums">
          <div className="flex justify-between gap-2"><dt>{facts.basis} before tax</dt><dd>{cash(facts.quote)}</dd></div>
          <div className="flex justify-between gap-2"><dt>− Materials &amp; labor</dt><dd>{cash(result.planned)}</dd></div>
          <div className="flex justify-between gap-2"><dt>− Travel</dt><dd>{preview.entered?cash(preview.trip):'Not entered'}</dd></div>
        </dl>
        <p className="mt-2 text-xs">{facts.quote===null?'Add a full price to calculate projected profit.':
          preview.issue?'Check the mileage entries to finish the projection.':
          preview.mileageOnly?mileageNote:
          preview.margin===null?'Enter mileage or complete labor and materials to see projected profit.':
          preview.entered?'Based on planned costs only.':'Travel is excluded until entered.'}</p>
      </>}
    </div>
    {ready && <div hidden={!home} className="space-y-2">
      <div className="rounded-xl border border-blue-200 p-3">
        <div className="flex items-center gap-2">
          <Route className="text-blue-700" size={20} aria-hidden/>
          <h4 className="font-bold">Travel</h4>
          <span className="ml-auto text-sm font-semibold tabular-nums">{preview.issue?'Check miles':preview.entered?cash(preview.trip):'Not entered'}</span>
        </div>
        <p id={idPrefix+'-route'} className="mb-2 mt-1 text-xs leading-5 text-slate-700">{hasRoute?
          'Public test locations only. Mileage shares the jobsite and map area with Geoapify to find nearby suppliers. Your start and stops are sent to calculate the round trip automatically.':
          'Use a total distance or enter miles per visit.'}</p>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          {hasRoute && <button type="button" aria-describedby={idPrefix+'-route'} onClick={e=>enter('route',e.currentTarget)}
            className="min-h-11 flex-1 rounded-lg bg-blue-700 px-3 text-white hover:bg-blue-800">Mileage</button>}
          <button type="button" onClick={e=>enter('manual',e.currentTarget)}
            className="min-h-11 flex-1 rounded-lg border border-blue-300 px-3 text-blue-800 hover:bg-blue-50">Enter miles</button>
        </div>
      </div>
      <button type="button" aria-label="Labor and materials" onClick={e=>enter('labor',e.currentTarget)}
        className="flex min-h-16 w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50">
        <Hammer className="shrink-0 text-blue-700" size={20} aria-hidden/>
        <span className="grow"><strong className="block">Labor &amp; materials</strong><span className="text-xs text-slate-600">Hours, hourly cost and supplies</span></span>
        <span className="text-sm font-semibold tabular-nums">{valid?cash(result.planned):'Edit'}</span>
        <ChevronRight size={18} className="shrink-0 text-blue-700" aria-hidden/>
      </button>
    </div>}
    <div hidden={!home}><RecordedResults result={facts} expense={expense}/></div>
    {plan.kind==='loading' && <p role="status">Loading estimated costs…</p>}
    {!ready && plan.kind!=='loading' && <p role="status">Estimated costs unavailable. <button type="button" className="font-semibold text-blue-800" onClick={reload}>Retry plan</button></p>}
    {ready && <fieldset ref={fields} className="min-w-0 space-y-3" disabled={saving}>
      <legend className="sr-only">Estimated job costs</legend>
      <div hidden={view!=='labor'} className="space-y-3">
        <p className="text-sm">Enter all three to save. Use 0 for none. Enter what labor costs your business, not what you charge.</p>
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
      </div>
      <div hidden={!mileage} className="space-y-3">
        {routing && !suppliers && <div className="space-y-2">
          <label className="block text-sm font-semibold">Starting address
            <input autoComplete="off" spellCheck={false} maxLength={240} value={base} placeholder="Street, city, state and ZIP"
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-400 px-2 text-base font-normal"
              onChange={e=>{setStarting(e.target.value);setEditingStart(true);}}
              onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}}}
              onBlur={()=>setEditingStart(false)}/>
          </label>
          <p className="text-xs text-slate-600">Leave the address field to update the route. Public test locations only.</p>
          <div className="grid grid-cols-2 items-end gap-2 text-sm">
            <label className="font-semibold">Cost per mile ($)
              <input autoComplete="off" inputMode="decimal" value={routeInput.rate} maxLength={8}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-400 px-2 text-base font-normal"
                onChange={e=>setRouteRate(e.target.value)}/>
            </label>
            <div role="status" className="rounded-lg bg-blue-50 p-2 text-blue-950">
              <span className="block text-xs">{distance===null?'Round trip':distance/100+' mi round trip'}</span>
              <strong>{preview.trip===null?'—':cash(preview.trip)}</strong>
            </div>
          </div>
          {distance!==null && preview.issue && <p className="text-sm text-amber-900">{preview.issue}</p>}
        </div>}
        {persistent && <div hidden={suppliers}><TravelDefaults key={kind+id} client={client} scope={scope} disabled={saving} onChange={setDefaults}
          route={routing?{base,rate:routeInput.rate}:undefined}/></div>}
        {routing && row.routeProperty && scope.kind==='draft' && <CalculatedMileage
          key={[scope.id,row.routeProperty.customer,row.routeProperty.property].join(':')}
          preview={suppliers} setPreview={setSuppliers} client={client} draft={scope.id} site={row.routeProperty} base={editingStart?'':base} input={routeInput} distance={setDistance}/>}
        {routing && !suppliers && <button type="button" className="min-h-11 text-sm font-semibold text-blue-800 underline"
          onClick={()=>setView('manual')}>Enter miles manually instead</button>}
        {!routing && <TravelFields input={displayed} result={preview} persistent={persistent}
          change={updateTravel} routing={row.routeProperty && scope.kind==='draft' &&
            <RoadMileage key={[scope.id,row.routeProperty.customer,row.routeProperty.property].join(':')}
              active={mileage} startOpen={false} client={client} draft={scope.id} site={row.routeProperty}
              defaultBase={defaults?.base??''} input={displayed} change={updateTravel} saving={saving}/>}/>}
      </div>
      {!suppliers && (!home || changed || feedback || conflict) && <>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 p-3 text-sm font-semibold">
          <span>{preview.mileageOnly?'Planned mileage cost':'Total planned costs'}</span><span>{cash(preview.total)}</span>
        </div>
        {routing && <>
          <p aria-live="polite" className="flex justify-between gap-2 font-semibold text-blue-950"><span>Projected profit before tax</span>{cash(preview.margin)}</p>
          {preview.mileageOnly && <p className={hint}>{mileageNote}</p>}
          <p className={hint}>Save replaces this job’s mileage, including extra visits. Back keeps your previous miles. Pins and addresses stay out of the job plan.</p>
          {needsCosts && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-950">Your route is ready. This plan also needs materials, labor hours and hourly cost to save. Your miles will carry over.</p>}
        </>}
        {!needsCosts && (onlyMiles ? <p className={hint}>Mileage can be saved separately.</p> : preview.entered && !valid && <p className={hint}>{!materials && !hours && !rate
          ? 'Materials and labor not entered.' : 'Complete the materials and labor fields.'} All three cost fields are required to save this plan. Enter 0 only for known zero costs.</p>)}
        {facts.quote===null && <p className={hint}>A fully priced scope or estimate is needed to project profit.</p>}
        {!mileage && preview.issue && <p role="status" className="text-sm text-amber-900">Check mileage before saving. {preview.issue}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!routeReady || !dirty || saving || conflict || Boolean(persistent && preview.issue)} onClick={()=>void savePlan()}
            className="min-h-11 w-full rounded-lg bg-blue-700 sm:w-auto px-3 text-sm font-semibold text-white disabled:opacity-60">
            {saving?'Saving…':temporary ? (dirty?'Save materials and labor only':'Materials and labor saved')
            :!routeReady?'Waiting for mileage and rate':!dirty?'Estimated costs saved':needsCosts?'Continue to labor and materials':feedback && !conflict && feedback.startsWith('Save not confirmed')?'Retry save':onlyMiles?'Save mileage':'Save estimated costs'}</button>
          {conflict && <button type="button" className="min-h-11 font-semibold text-blue-800" onClick={reload}>Reload saved plan</button>}
          {dirty && !routing && !onlyMiles && !saving && !feedback && <span className={hint}>{!materials && !hours && !rate?'Materials and labor are blank.':'Unsaved changes'}</span>}
        </div>
        {feedback && (!routing || !dirty || !feedback.includes('saved privately')) && <p className={hint} role="status">{feedback}</p>}
      </>}
    </fieldset>}
  </section>;
}
