import { useId, useRef, useLayoutEffect, useState, type ReactNode } from 'react';
import { ChevronDown, Pencil, Plus } from 'lucide-react';
import type { PricingActionsProps } from '../work/PricingActions';
import { JobContact, JobDocumentBanner } from '../work/JobDocument';
import { writing } from '../work/pricingModel';
import type { PricingValidation } from '../work/usePricingValidation';
import { DraftCustomerCombobox } from './DraftCustomerCombobox';
import type { SharedDraftComposerDraft } from './draftComposerTypes';
import {
  applyDraftCustomerSelection, clearDraftCustomerSelection, selectedDraftCustomerKey,
  type DraftCustomerOption,
} from './draftCustomerOptions';

type Props = {
  business?: string;
  logo?: string | null;
  draft: SharedDraftComposerDraft;
  customers: DraftCustomerOption[];
  disabled: boolean;
  saving?: boolean;
  onAddCustomer?: () => void;
  onChange: (next: SharedDraftComposerDraft) => void;
  customerCreationPanel?: ReactNode;
  onSubjectChange?: Props['onChange'];
  validation?: PricingValidation;
  pricing?: PricingActionsProps;
  addCustomerDisabled?: boolean;
  starting?: boolean;
  stage?: string;
  propertyIssue?: string;
};

const label = 'mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500';
const field = 'min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-950 placeholder:text-slate-400 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 aria-invalid:border-red-500 md:text-sm';
const suggestions = ['Service call', 'Repair', 'Installation'];

// The customer, property and title stay mounted while the job receives its durable ID.
export function JobDocumentFields({business, logo, draft, customers, disabled, onAddCustomer, addCustomerDisabled,
  customerCreationPanel, onChange, onSubjectChange = onChange, validation, pricing, starting, saving, stage, propertyIssue}: Props) {
  const id = useId();
  const key = selectedDraftCustomerKey(draft);
  const selected = customers.find(option => option.key === key);
  const propertyId = draft.subject_type === 'connected' ? draft.home_id : draft.local_home_id;
  const showProperty = selected && (selected.properties.length > 0 || propertyId);
  const title = useRef<HTMLInputElement>(null);
  const errorId = id + '-error';
  const [editing,setEditing] = useState(!selected || !draft.title.trim());
  const invalid = propertyIssue || validation?.problem?.field === 'customer' || validation?.problem?.field === 'title';
  const expanded = editing || !selected || !draft.title.trim() || Boolean(invalid);
  const [address,setAddress] = useState({serviceLabel:'',serviceAddress:''});
  const read = useRef(pricing?.service);
  useLayoutEffect(() => {read.current = pricing?.service;});
  useLayoutEffect(() => {
    let current = true;
    setAddress({serviceLabel:'',serviceAddress:''});
    if (!expanded && propertyId && read.current) {
      void read.current().then(result => {if (current) setAddress(result);}).catch(() => {});
    }
    return () => {current = false;};
  }, [expanded, key, propertyId, pricing?.tools.connections, pricing?.tools.locals]);
  function editTitle() {
    setEditing(true);
    requestAnimationFrame(() => title.current?.focus());
  }
  return (
    <section aria-label="Customer and work">
      <JobDocumentBanner business={business} logo={logo} title={draft.title.trim()} stage={stage ?? 'Unsent'} edit={editTitle}/>
      {!expanded && <JobContact customer={selected?.label ?? ''} edit={() => setEditing(true)}
        property={<div data-testid="job-overview-property">
          <strong>{address.serviceLabel || (!propertyId ? 'Not selected' : !address.serviceAddress ? '—' : '')}</strong>
          {address.serviceAddress && <p className="whitespace-pre-line text-sm text-slate-600">{address.serviceAddress}</p>}
        </div>}/>}
      <div hidden={!expanded} className="space-y-2 border-b py-3">
      <p className="text-xs text-slate-600"><strong>* Required</strong> · {starting ? 'Customer and title auto-save.' : 'Saving this job sends nothing.'}</p>
      <div className={showProperty ? 'grid gap-3 sm:grid-cols-2 sm:items-end' : ''}>
        <DraftCustomerCombobox
          testId="durable-draft-customer" options={customers} value={key} disabled={disabled || saving}
          required
          error={validation?.problem?.field === 'customer' ? validation.problem.message : undefined}
          labelAction={onAddCustomer ? (
            <button type="button" data-testid="durable-draft-add-customer" onClick={onAddCustomer}
              disabled={disabled || addCustomerDisabled}
              className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-blue-700 hover:text-blue-900 disabled:opacity-50">
              <Plus size={15} aria-hidden="true" /> Add new customer
            </button>
          ) : <span aria-hidden="true" className="min-h-10" />}
          onChange={option => onSubjectChange(option ? applyDraftCustomerSelection(draft, option) : clearDraftCustomerSelection(draft))}
        />
        {showProperty && (
          <div>
            <label className={label} htmlFor={id + '-property'}>Property <span className="font-normal normal-case tracking-normal">(optional)</span></label>
            <div className="relative">
              <select id={id + '-property'} disabled={disabled || saving} data-testid="durable-draft-property" className={field + ' appearance-none truncate pr-9'}
                value={propertyId} aria-invalid={Boolean(propertyIssue)} aria-describedby={propertyIssue ? errorId : undefined}
                onChange={event => onSubjectChange({
                  ...draft, home_id: draft.subject_type === 'connected' ? event.target.value : '',
                  local_home_id: draft.subject_type === 'local' ? event.target.value : '', service_request_id: '',
                })}>
                <option value="">Choose later</option>
                {selected.properties.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} aria-hidden="true" />
            </div>
            {propertyIssue && <p id={errorId} role="alert" className="mt-1 text-sm text-red-700">{propertyIssue}</p>}
          </div>
        )}
      </div>
      {customerCreationPanel}
      <div>
        <label className={label + " after:text-blue-700 after:content-['_*']"} htmlFor={id + '-title'}>Job title</label>
        <div className="flex items-center gap-2">
          <input id={id + '-title'} ref={title} className={field + ' min-w-0 font-semibold'} required value={draft.title}
            aria-label="Job title"
            {...validation?.bind('title')} placeholder="e.g. Kitchen faucet replacement" onChange={event => onChange({...draft, title: event.target.value})} />
          {selected && !!draft.title.trim() && !propertyIssue && <button type="button" className="job-link shrink-0" onClick={() => setEditing(false)}>Done</button>}
        </div>
        {validation?.note('title')}
        {starting && !draft.title.trim() && <div role="group" aria-label="Quick job titles" className="mt-2 flex flex-wrap gap-2">
          {suggestions.map(text => (
            <button type="button" key={text} className="min-h-9 rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              onClick={() => { onChange({...draft, title: text}); title.current?.focus(); }}>
              {text}
            </button>
          ))}
        </div>}
      </div>
      </div>
      <div className="job-scope relative">
        <label htmlFor={id + '-scope'}>Scope of work</label>
        <textarea id={id + '-scope'} rows={1} className="resize-y pr-7 text-base sm:text-[15px]" value={draft.scope}
          {...writing} {...validation?.bind('scope')} aria-label="Scope of work"
          placeholder="What needs doing? Required for estimates." onChange={event => onChange({...draft, scope: event.target.value})}/>
        <Pencil aria-hidden className="pointer-events-none absolute right-1 top-12 text-blue-600" size={15}/>
        {validation?.note('scope')}
      </div>
    </section>
  );
}
