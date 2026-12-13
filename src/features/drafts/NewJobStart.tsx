import { useId, useRef, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { buttonClass } from '../../ui/buttonClass';
import { DraftCustomerCombobox } from './DraftCustomerCombobox';
import type { SharedDraftComposerDraft } from './draftComposerTypes';
import {
  applyDraftCustomerSelection, clearDraftCustomerSelection, selectedDraftCustomerKey,
  type DraftCustomerOption,
} from './draftCustomerOptions';

export type JobStartIssue = { field: 'customer' | 'property' | 'title' | 'form'; message: string; uncertain?: boolean };

type Props = {
  draft: SharedDraftComposerDraft;
  customers: DraftCustomerOption[];
  disabled: boolean;
  saving: boolean;
  onAddCustomer?: () => void;
  onChange: (next: SharedDraftComposerDraft) => void;
  onCreate: () => Promise<JobStartIssue | undefined>;
  onCancel: () => void;
  onCheckJobs: () => void;
};

const label = 'mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500';
const field = 'min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-950 placeholder:text-slate-400 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 aria-invalid:border-red-500 md:text-sm';
const suggestions = ['Service call', 'Repair', 'Installation'];

export function NewJobStart({ draft, customers, disabled, saving, onAddCustomer, onChange, onCreate, onCancel, onCheckJobs }: Props) {
  const id = useId();
  const customer = useRef<HTMLInputElement>(null);
  const property = useRef<HTMLSelectElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLParagraphElement>(null);
  const [issue, setIssue] = useState<JobStartIssue>();
  const key = selectedDraftCustomerKey(draft);
  const selected = customers.find(option => option.key === key);
  const propertyId = draft.subject_type === 'connected' ? draft.home_id : draft.local_home_id;
  const errorId = id + '-error';

  function show(problem: JobStartIssue) {
    setIssue(problem);
    requestAnimationFrame(() => ({ customer, property, title, form })[problem.field].current?.focus());
  }

  function change(next: SharedDraftComposerDraft) {
    if (!issue?.uncertain) setIssue(undefined);
    onChange(next);
  }

  async function create() {
    if (disabled || issue?.uncertain) return;
    if (!selected) return show({field: 'customer', message: onAddCustomer ? 'Choose a customer from the list or add a new customer.' : 'Choose a customer from the list.'});
    if (propertyId && !selected.properties.some(p => p.id === propertyId))
      return show({field: 'property', message: 'Choose an available property or leave it unselected.'});
    if (!draft.title.trim()) return show({field: 'title', message: 'Enter a job title.'});
    setIssue(undefined);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const problem = await onCreate();
    if (problem) show(problem);
  }

  const error = (name: JobStartIssue['field']) => issue?.field === name && (
    <p id={errorId} role="alert" ref={name === 'form' ? form : undefined} tabIndex={-1}
      className="mt-1 text-sm font-medium text-red-700">{issue.message}</p>
  );

  return (
    <form noValidate data-testid="new-job-start" onSubmit={event => { event.preventDefault(); void create(); }}>
      <fieldset className="min-w-0 space-y-5" disabled={disabled}>
        <div className="space-y-3">
          <DraftCustomerCombobox
            testId="durable-draft-customer" options={customers} value={key} disabled={disabled}
            required inputRef={customer} error={issue?.field === 'customer' ? issue.message : undefined}
            labelAction={onAddCustomer && !issue?.uncertain && (
              <button type="button" data-testid="durable-draft-add-customer" onClick={onAddCustomer}
                className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-blue-700 hover:text-blue-900">
                <Plus size={15} aria-hidden="true" /> Add new customer
              </button>
            )}
            onChange={option => change(option ? applyDraftCustomerSelection(draft, option) : clearDraftCustomerSelection(draft))}
          />
          {selected && (selected.properties.length > 0 || propertyId) && (
            <div>
              <label className={label} htmlFor={id + '-property'}>Property <span className="font-normal normal-case tracking-normal">(optional)</span></label>
              <div className="relative">
              <select id={id + '-property'} ref={property} data-testid="durable-draft-property" className={field + ' appearance-none truncate pr-9'}
                value={propertyId} aria-invalid={issue?.field === 'property'} aria-describedby={issue?.field === 'property' ? errorId : undefined}
                onChange={event => change({
                  ...draft, home_id: draft.subject_type === 'connected' ? event.target.value : '',
                  local_home_id: draft.subject_type === 'local' ? event.target.value : '', service_request_id: '',
                })}>
                <option value="">Choose later</option>
                {selected.properties.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} aria-hidden="true" />
              </div>
              {error('property')}
            </div>
          )}
        </div>
        <div>
          <label className={label + " after:text-blue-700 after:content-['_*']"} htmlFor={id + '-title'}>Job title</label>
          <input id={id + '-title'} ref={title} className={field} required value={draft.title}
            aria-invalid={issue?.field === 'title'} aria-describedby={issue?.field === 'title' ? errorId : undefined}
            placeholder="e.g. Kitchen faucet replacement" onChange={event => change({...draft, title: event.target.value})} />
          {error('title')}
          <div role="group" aria-label="Quick job titles" className="mt-2 flex flex-wrap gap-2">
            {suggestions.map(text => (
              <button type="button" key={text} className="min-h-9 rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                onClick={() => { change({...draft, title: text}); title.current?.focus(); }}>
                {text}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className={label} htmlFor={id + '-scope'}>What needs doing? <span className="font-normal normal-case tracking-normal">(optional)</span></label>
          <textarea id={id + '-scope'} className={field + ' block resize-y'} rows={3} value={draft.scope}
            placeholder="Describe the work or add details later" onChange={event => change({...draft, scope: event.target.value})}/>
        </div>
        {error('form')}
        <div className="space-y-2">
          <button type="submit" disabled={issue?.uncertain} className={buttonClass() + ' min-h-11 w-full disabled:opacity-60'}>{saving ? 'Creating job…' : 'Create job'}</button>
          <p className="text-center text-xs text-slate-500">Nothing is sent to the customer.</p>
          <button type="button" onClick={issue?.uncertain ? onCheckJobs : onCancel} className="min-h-10 w-full text-sm font-semibold text-slate-600 hover:text-slate-900">{issue?.uncertain ? 'All jobs' : 'Cancel'}</button>
        </div>
      </fieldset>
    </form>
  );
}
