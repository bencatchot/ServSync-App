import { JobActionTarget } from '../work/jobActionTarget';
import { documentBar, documentCanvas, lineSection, lineTools } from '../work/JobDocument';
import { JobDocumentFields } from './JobDocumentFields';
import { usePricingValidation } from '../work/usePricingValidation';
import '../work/pricing.css';
import { PricingFields } from '../work/PricingFields';
import { adjustments, invoiceSettings, needsDocument, writing } from '../work/pricingModel';
import { PricingSheet } from '../work/PricingSheet';
import { PricingActions, type PricingActionsProps } from '../work/PricingActions';
import { DraftEstimatePreview } from '../onboarding/DraftEstimatePreview';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, FileText, Loader2, Plus, Save, X } from 'lucide-react';
import { ActionFeedback, type ActionFeedbackMessage, type ActionFeedbackTone } from '../feedback/ActionFeedback';
import { DraftPriceBookPicker } from '../price-book/DraftPriceBookPicker';
import type { PriceBookLoadState } from '../price-book/priceBookView';
import { WorkComposerLineItemRow } from '../work-composer/WorkComposerLineItemRow';
import { useAddedLineFocus, useInvoiceAddLineTouch } from '../work-composer/useAddedLineFocus';
import { WorkComposerTotalsPanel } from '../work-composer/WorkComposerTotals';
import type { WorkComposerLineDraft } from '../work-composer/types';
import { createWorkComposerLineDraft, duplicateWorkComposerLineDraft, workComposerDraftFinancialBreakdown } from '../work-composer/workComposerDrafts';
import { draftJobTotalsRows } from '../jobs/draftJobMappings';
import {
  createDraftChecklistSnapshot,
  draftChecklistSourceMatchesDraftSubject,
  type DraftChecklistSourceOption,
} from './checklistDraftScope';
import { DraftOutcomeSelector } from './DraftOutcomeSelector';
import { DraftCustomerCombobox } from './DraftCustomerCombobox';
import type { DraftIntendedOutput, SharedDraftComposerDraft } from './draftComposerTypes';
import {
  applyEstimateTemplateToSharedDraft,
  draftHasMeaningfulSavedWorkTemplateContent,
  type SavedWorkTemplateApplyMode,
} from './savedWorkTemplateDraftIntegration';
import { formatMoney } from '../../utils/format';
import type { ContractorPriceBookItem, EstimateLaborMode, EstimateTemplate } from '../../types';
import {
  applyDraftCustomerSelection,
  clearDraftCustomerSelection,
  selectedDraftCustomerKey,
  type DraftCustomerOption,
} from './draftCustomerOptions';

type ContractorDraftComposerProps = {
  estimatePracticeOnly?: boolean;
  actionBarExtra?: ReactNode;
  inlineFeedback?: ReactNode;
  backLabel?: string;
  jobLabels?: boolean;
  pricing?: PricingActionsProps;
  jobStage?: string;
  propertyIssue?: string;
  previewBusinessName?: string;
  previewBusinessLogoUrl?: string;
  onEstimatePreview?: () => void;
  practiceMode?: boolean;
  draft: SharedDraftComposerDraft;
  customerOptions: DraftCustomerOption[];
  checklistOptions?: DraftChecklistSourceOption[];
  savedWorkTemplates?: EstimateTemplate[];
  priceBookItems?: ContractorPriceBookItem[];
  priceBookLoadState?: PriceBookLoadState;
  priceBookLoadError?: string;
  canViewPriceBook?: boolean;
  currentDraftId?: string | null;
  canSave: boolean;
  saving: boolean;
  interactionDisabled?: boolean;
  invoiceOutputAvailable?: boolean;
  invoiceOutputUnavailableReason?: string;
  launchLabel?: string | null;
  launchDisabled?: boolean;
  launchDisabledReason?: string;
  launchBusy?: boolean;
  launchRecoveryLabel?: string | null;
  feedback?: (ActionFeedbackMessage & { tone: ActionFeedbackTone }) | null;
  onAddCustomer?: () => void;
  addCustomerDisabled?: boolean;
  customerCreationPanel?: ReactNode;
  onChange: (draft: SharedDraftComposerDraft) => void;
  onSave: () => void;
  onLaunch?: () => void;
  onDiscardPreparedLaunch?: () => void;
  onBack: () => void;
  onRemovePersistedLine: (id: string) => void;
};

function fieldClass() {
  return 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-950 placeholder:text-slate-400 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 md:text-sm';
}

function composerField(label: string, children: React.ReactNode) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function formatDraftLaborHours(value: number) {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function ContractorDraftComposer({
  estimatePracticeOnly = false,
  actionBarExtra,
  inlineFeedback,
  backLabel = 'Back to Work',
  jobLabels = false,
  pricing, jobStage, propertyIssue,
  previewBusinessName, previewBusinessLogoUrl, onEstimatePreview, practiceMode = false,
  draft,
  customerOptions,
  checklistOptions = [],
  savedWorkTemplates = [],
  priceBookItems = [],
  priceBookLoadState = 'idle',
  priceBookLoadError = '',
  canViewPriceBook = false,
  currentDraftId,
  canSave,
  saving,
  interactionDisabled = false,
  invoiceOutputAvailable = false,
  invoiceOutputUnavailableReason = '',
  launchLabel = null,
  launchDisabled = false,
  launchDisabledReason = '',
  launchBusy = false,
  launchRecoveryLabel = null,
  feedback,
  onAddCustomer,
  addCustomerDisabled = false,
  customerCreationPanel,
  onChange,
  onSave,
  onLaunch,
  onDiscardPreparedLaunch,
  onBack,
  onRemovePersistedLine,
}: ContractorDraftComposerProps) {
  // This row stays outside Draft state until edited, so it cannot dirty or block saving.
  const [starterLine] = useState(() => createWorkComposerLineDraft());
  // A requested blank row stays out of the plan until the first edit.
  // Even a single changed field promotes the row, with no filtering by price.
  const [blank, setBlank] = useState<WorkComposerLineDraft>();
  const pending = pricing && draft.line_items.length ? blank : undefined;
  const displayedLines = pending ? [...draft.line_items,pending] : draft.line_items.length ? draft.line_items : [starterLine];
  const { lineContainerRef, focusAddedLine } = useAddedLineFocus();
  const addLineTouch = useInvoiceAddLineTouch();
  const [expandedLineIds, setExpandedLineIds] = useState<Set<string>>(() => new Set());
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<EstimateTemplate | null>(null);
  const [templateFeedback, setTemplateFeedback] = useState<{ tone: ActionFeedbackTone; title: string; body: string } | null>(null);
  const [applyingTemplateId, setApplyingTemplateId] = useState<string | null>(null);
  const [jobActions,setJobActions] = useState<HTMLDivElement|null>(null);
  const jobHeading = useRef<HTMLHeadingElement>(null);
  const inPricing = Boolean(pricing);
  useLayoutEffect(() => {
    const heading = jobHeading.current;
    if (!inPricing || !heading) return;
    heading.focus({ preventScroll: true });
    heading.closest('main')?.scrollTo({ top: 0, behavior: 'instant' });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [inPricing]);

  const templateApplyResetTimer = useRef<number | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
  const documentActions = useRef<HTMLDivElement>(null);
  const [saveChoice, setSaveChoice] = useState(false);
  const [notesOpen, setNotesOpen] = useState(Boolean(draft.notes.trim()));
  const [laborSettingsOpen, setLaborSettingsOpen] = useState(!estimatePracticeOnly && Boolean(Number(draft.labor_rate) || Number(draft.job_labor_hours)));
  const laborSettingsRef = useRef<HTMLDetailsElement>(null);
  const standardIntent = useRef<DraftIntendedOutput | null>(draft.work_format === 'standard' ? draft.intended_output : null);
  const previousChecklist = useRef(draft.checklist_source);
  const selectedCustomerKey = selectedDraftCustomerKey(draft);
  const selectedCustomer = customerOptions.find(option => option.key === selectedCustomerKey) ?? null;
  const validation = usePricingValidation(draft, Boolean(selectedCustomer && !selectedCustomer.savedFallback),
    id => setExpandedLineIds(prev => new Set(prev).add(id)), () => setLaborSettingsOpen(true));
  const selectedPropertyId = draft.subject_type === 'connected' ? draft.home_id : draft.local_home_id;
  const totals = workComposerDraftFinancialBreakdown(draft);
  const totalLabel = formatMoney(totals.subtotalCents);
  const invoiceTotals = pricing && draft.pricingOptions && invoiceSettings(draft.pricingOptions)
    ? adjustments(totals.subtotalCents, draft.pricingOptions) : null;
  const hasUnpricedLines = draft.line_items.some(line => !line.unit_price.trim());
  const subjectTypeLocked = Boolean(currentDraftId);
  const isChecklistDraft = draft.work_format === 'inspection_checklist';
  const selectedChecklistKey = draft.checklist_source
    ? `${draft.checklist_source.source_kind}:${draft.checklist_source.source_id}`
    : '';
  const eligibleChecklistOptions = checklistOptions.filter(option => draftChecklistSourceMatchesDraftSubject(option, draft));
  const selectedChecklist = eligibleChecklistOptions.find(option => `${option.source_kind}:${option.source_id}` === selectedChecklistKey) ?? null;
  const isEstimateIntent = draft.intended_output === 'estimate';
  const isInvoiceIntent = draft.intended_output === 'invoice';
  const showEstimateLaborControls = !isChecklistDraft && (isEstimateIntent || inPricing);
  const workItemsHeading = pricing ? 'Line items' : isEstimateIntent ? 'Estimate line items' : isInvoiceIntent ? 'Draft Invoice line items' : draft.intended_output === 'job' ? 'Job work scope' : 'Work items';
  const workItemsDescription = pricing ? 'Add labor, materials or fees and set your prices.' : isEstimateIntent
    ? 'Add the work and pricing your customer will review.'
    : isInvoiceIntent
      ? 'Add the work to include in the draft Invoice. Nothing is sent.'
      : 'Add labor, materials, or fees. You can keep planning before choosing a next step.';
  const addLineLabel = isEstimateIntent ? 'Add estimate line' : isInvoiceIntent ? 'Add Line' : 'Add work line';
  const totalsTitle = pricing ? 'Subtotal' : isEstimateIntent ? 'Draft Estimate total' : isInvoiceIntent ? 'Draft Invoice total' : draft.intended_output === 'job' ? 'Draft Job total' : 'Draft total';
  const savedTemplateCount = savedWorkTemplates.length;
  const templateSelectionDisabled = interactionDisabled || isChecklistDraft;

  useEffect(() => {
    setExpandedLineIds(prev => {
      const next = new Set(prev);
      let changed = false;
      draft.line_items.forEach(line => {
        if ((line.room_label?.trim() || line.location_label?.trim() || line.internal_notes?.trim()) && !next.has(line.id)) {
          next.add(line.id);
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [draft.line_items]);

  useEffect(() => {
    return () => {
      if (templateApplyResetTimer.current !== null) {
        window.clearTimeout(templateApplyResetTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isChecklistDraft) return;
    setTemplatePickerOpen(false);
    setPendingTemplate(null);
  }, [isChecklistDraft]);

  useEffect(() => {
    if (!pendingTemplate) return;
    if (!savedWorkTemplates.some(template => template.id === pendingTemplate.id)) {
      setPendingTemplate(null);
    }
  }, [pendingTemplate, savedWorkTemplates]);

  const updateLine = (index: number, updates: Partial<WorkComposerLineDraft>) => {
    const line = displayedLines[index];
    if (index === draft.line_items.length) setBlank(undefined);
    const next = [...draft.line_items];
    next[index] = { ...line, ...updates };
    onChange({ ...draft, line_items: next });
  };

  const addLine = () => {
    if (pricing) {
      const empty = draft.line_items.length ? pending ?? createWorkComposerLineDraft() : starterLine;
      if (!pending && draft.line_items.length) {
        focusAddedLine(empty.id);
        setBlank(empty);
      } else {
        const input = lineContainerRef.current?.querySelectorAll<HTMLInputElement>('[data-estimate-line-description-id]')[draft.line_items.length];
        input?.focus();
      }
      return;
    }
    const line = createWorkComposerLineDraft();
    if (isInvoiceIntent) focusAddedLine(line.id);
    onChange({
      ...draft,
      line_items: [...(isInvoiceIntent ? displayedLines : draft.line_items), line],
    });
  };

  const addPriceBookLines = (lines: WorkComposerLineDraft[]) => {
    if (lines.length === 0) return;
    setBlank(undefined);
    onChange({
      ...draft,
      line_items: [...draft.line_items, ...lines],
    });
  };

  const resetTemplateApplyGuard = () => {
    if (templateApplyResetTimer.current !== null) {
      window.clearTimeout(templateApplyResetTimer.current);
    }
    templateApplyResetTimer.current = window.setTimeout(() => {
      setApplyingTemplateId(null);
      templateApplyResetTimer.current = null;
    }, 250);
  };

  const applyTemplate = (template: EstimateTemplate, mode: SavedWorkTemplateApplyMode) => {
    if (applyingTemplateId || templateSelectionDisabled) return;
    setApplyingTemplateId(template.id);
    setBlank(undefined);
    if (pricing && mode === 'replace') {
      draft.line_items.forEach(line => { if (line.job_work_item_id) onRemovePersistedLine(line.job_work_item_id); });
    }
    const nextDraft = applyEstimateTemplateToSharedDraft(draft, template, mode);
    onChange(nextDraft);
    setTemplatePickerOpen(false);
    setPendingTemplate(null);
    setTemplateFeedback({
      tone: 'success',
      title: mode === 'replace' ? 'Template applied' : 'Template added',
      body: mode === 'replace'
        ? `${template.name} replaced the reusable work content. Customer, property, and output stay unchanged.`
        : `${template.name} was added to the current work.`,
    });
    resetTemplateApplyGuard();
  };

  const chooseTemplate = (template: EstimateTemplate) => {
    setTemplateFeedback(null);
    if (templateSelectionDisabled) return;
    if (draftHasMeaningfulSavedWorkTemplateContent(draft)) {
      setPendingTemplate(template);
      return;
    }
    applyTemplate(template, 'replace');
  };

  const removeLine = (index: number) => {
    if (pricing && index === draft.line_items.length) {
      setBlank(undefined);
      return;
    }
    if (draft.line_items.length === 1) setBlank(undefined);
    const line = draft.line_items[index];
    if (line?.job_work_item_id) onRemovePersistedLine(line.job_work_item_id);
    onChange({
      ...draft,
      line_items: draft.line_items.filter((_, lineIndex) => lineIndex !== index),
    });
  };

  const updateIntent = (intendedOutput: DraftIntendedOutput | null) => {
    onChange({
      ...draft,
      intended_output: intendedOutput,
      estimate_session: intendedOutput === 'estimate' ? { ...draft.estimate_session, visited: true } : draft.estimate_session,
      job_session: intendedOutput === 'job' ? { ...draft.job_session, visited: true } : draft.job_session,
      invoice_session: intendedOutput === 'invoice' ? { ...draft.invoice_session, visited: true } : draft.invoice_session,
    });
  };

  const updateLaborMode = (laborMode: EstimateLaborMode) => {
    onChange({ ...draft, labor_mode: laborMode });
  };

  const updateWorkFormat = (workFormat: SharedDraftComposerDraft['work_format']) => {
    if (workFormat === draft.work_format) return;
    if (workFormat === 'inspection_checklist') standardIntent.current = draft.intended_output;
    else previousChecklist.current = draft.checklist_source;
    const rememberedChecklist = eligibleChecklistOptions.find(option =>
      option.source_kind === previousChecklist.current?.source_kind && option.source_id === previousChecklist.current?.source_id);
    onChange({
      ...draft,
      work_format: workFormat,
      intended_output: workFormat === 'inspection_checklist' ? 'job' : standardIntent.current,
      checklist_source: workFormat === 'inspection_checklist' && rememberedChecklist ? createDraftChecklistSnapshot(rememberedChecklist) : null,
      job_session: workFormat === 'inspection_checklist' ? { ...draft.job_session, visited: true } : draft.job_session,
      invoice_session: draft.invoice_session,
    });
  };

  const updateChecklistSource = (value: string) => {
    const option = eligibleChecklistOptions.find(item => `${item.source_kind}:${item.source_id}` === value) ?? null;
    onChange({
      ...draft,
      work_format: 'inspection_checklist',
      intended_output: 'job',
      checklist_source: option ? createDraftChecklistSnapshot(option) : null,
      job_session: { ...draft.job_session, visited: true },
    });
  };

  const updateDraftSubject = (nextDraft: SharedDraftComposerDraft) => {
    const selectedOption = checklistOptions.find(option => `${option.source_kind}:${option.source_id}` === selectedChecklistKey) ?? null;
    onChange(selectedOption && !draftChecklistSourceMatchesDraftSubject(selectedOption, nextDraft)
      ? { ...nextDraft, checklist_source: null }
      : nextDraft);
  };

  const templateChoices = templatePickerOpen && (
            <div className="mt-3 rounded-xl border border-blue-100 bg-white p-3" data-testid="durable-draft-template-picker">
              {savedWorkTemplates.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm text-slate-500" data-testid="durable-draft-template-empty">
                  Saved estimate templates from Templates will appear here when available.
                </div>
              ) : (
                <div className="grid gap-2 md:grid-cols-2">
                  {savedWorkTemplates.map(template => (
                    <button
                      key={template.id}
                      type="button"
                      className="min-h-11 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                      data-testid="durable-draft-template-option"
                      disabled={Boolean(applyingTemplateId)}
                      onClick={() => chooseTemplate(template)}
                    >
                      <span className="block text-sm font-bold text-slate-950">{template.name}</span>
                      <span className="mt-1 block text-xs font-medium text-slate-500">
                        {template.trade || 'Saved work'} / {template.line_items.length} line{template.line_items.length === 1 ? '' : 's'}
                        {pricing && (template.line_items.some(line => line.unit_price_cents != null) ? ' · Includes saved pricing' : ' · Add prices')}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {pendingTemplate ? (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3" data-testid="durable-draft-template-confirmation">
                  <p className="text-sm font-bold text-amber-950">Apply {pendingTemplate.name}?</p>
                  <p className="mt-1 text-xs leading-5 text-amber-900">
                    Add to this job or replace its scope, notes and line items.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                      data-testid="durable-draft-template-replace"
                      disabled={Boolean(applyingTemplateId)}
                      onClick={() => applyTemplate(pendingTemplate, 'replace')}
                    >
                      <FileText size={15} />
                      Replace
                    </button>
                    <button
                      type="button"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                      data-testid="durable-draft-template-add"
                      disabled={Boolean(applyingTemplateId)}
                      onClick={() => applyTemplate(pendingTemplate, 'add')}
                    >
                      <Plus size={15} />
                      Add
                    </button>
                    <button
                      type="button"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                      data-testid="durable-draft-template-cancel"
                      onClick={() => setPendingTemplate(null)}
                    >
                      <X size={15} />
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
  );

  const workFormat = (
      !estimatePracticeOnly && <div className="grid gap-3 md:grid-cols-2">
        {!practiceMode && composerField('Work format', (
          <select
            data-testid="durable-draft-work-format"
            disabled={estimatePracticeOnly}
            className={fieldClass()}
            value={draft.work_format}
            onChange={event => updateWorkFormat(event.target.value as SharedDraftComposerDraft['work_format'])}
          >
            <option value="standard">Standard work scope</option>
            <option value="inspection_checklist">Inspection Checklist</option>
          </select>
        ))}
      </div>
  );
  const extraDetails = (<>
      {!estimatePracticeOnly && <details open={notesOpen} onToggle={event => setNotesOpen(event.currentTarget.open)} className="group rounded-xl border border-slate-200 bg-white px-3 py-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-slate-700">
          Private notes <span className="flex items-center gap-2 text-xs font-normal text-slate-500">{draft.notes.trim() ? 'Notes added' : 'Optional'} <ChevronDown size={16} className="transition group-open:rotate-180" /></span>
        </summary>
        <div className="space-y-2 pb-2">
      {composerField('Private notes', (
        <textarea
          className={`${fieldClass()} min-h-[96px] resize-y`}
          value={draft.notes}
          onChange={event => onChange({ ...draft, notes: event.target.value })}
          placeholder="Visible only to your company and not copied to the customer-facing Estimate, Job, or Invoice."
          aria-describedby="durable-draft-private-notes-help"
        />
      ))}
      <p id="durable-draft-private-notes-help" className="text-xs leading-5 text-slate-500">
        Contractor-only planning notes. These are not copied to the customer-facing Estimate, Job, or Invoice.
      </p>

        </div>
      </details>}
        {pricing && !pricing.pendingJob && <details><summary className="cursor-pointer py-2 text-sm font-semibold text-slate-600">Inspection checklist · Optional</summary>{needsDocument(draft) ? <p>Save your document settings before switching work format.</p> : workFormat}</details>}
  </>);
  const detailFields = (
      <div className="space-y-3">

        <div><h3 className="text-base font-bold text-slate-950">{estimatePracticeOnly ? '1. Describe the work' : '1. Customer & work'}</h3><p className="mt-1 text-sm text-slate-500">{estimatePracticeOnly ? 'Fictional Customer · Fictional property' : 'Start with the work you have in mind. Choose a customer before saving this Draft.'}</p></div>
      {!estimatePracticeOnly && <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-end">
        <DraftCustomerCombobox
          testId="durable-draft-customer"
          options={customerOptions}
          value={selectedCustomerKey}
          disabled={interactionDisabled}
          onChange={option => updateDraftSubject(option
            ? applyDraftCustomerSelection(draft, option)
            : clearDraftCustomerSelection(draft))}
        />
        {onAddCustomer ? (
          <button
            type="button"
            onClick={onAddCustomer}
            disabled={interactionDisabled || addCustomerDisabled}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-blue-700 shadow-sm hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 md:w-auto"
            data-testid="durable-draft-add-customer"
          >
            <Plus size={15} />
            Add new customer
          </button>
        ) : null}
        {composerField('Property', (
          <select
            data-testid="durable-draft-property"
            className={fieldClass()}
            value={selectedPropertyId}
            onChange={event => updateDraftSubject({
              ...draft,
              home_id: draft.subject_type === 'connected' ? event.target.value : '',
              local_home_id: draft.subject_type === 'local' ? event.target.value : '',
              service_request_id: '',
            })}
            disabled={!selectedCustomer}
          >
            <option value="">Choose property...</option>
            {(selectedCustomer?.properties ?? []).map(property => (
              <option key={property.id} value={property.id}>{property.label}</option>
            ))}
          </select>
        ))}
      </div>}
      {customerCreationPanel}
      {subjectTypeLocked && !estimatePracticeOnly ? (
        <p className="text-xs font-medium text-slate-500">
          This saved work keeps its original customer type. You can choose another customer of the same type.
        </p>
      ) : null}

      <div className="grid gap-3">
        {composerField(jobLabels ? 'Job title' : 'What needs doing?', (
          <input
            className={fieldClass()}
            aria-label={jobLabels ? 'Job title' : 'What needs doing?'}
            value={draft.title}
            onChange={event => onChange({ ...draft, title: event.target.value })}
            placeholder="e.g. Kitchen faucet replacement"
          />
        ))}
      </div>

      {composerField(jobLabels ? 'What needs doing?' : 'Scope / description', (
        <textarea {...validation.bind('scope')}
          className={fieldClass() + ' min-h-[110px] resize-y'}
          value={draft.scope}
          onChange={event => onChange({ ...draft, scope: event.target.value })}
          placeholder="Describe the work to perform, materials to use, or customer expectations."
        />
      ))}

      {validation.note('scope')}

      {extraDetails}
      </div>
  );

  return (
    <div ref={validation.root} className={'draft-editor [&_input]:scroll-mt-40 [&_textarea]:scroll-mt-40 [&_select]:scroll-mt-40 ' + (pricing ? 'pricing-editor space-y-3' : 'space-y-5')} data-testid="shared-draft-composer">
      {pricing && <div className="flex items-center justify-between gap-2">
        <button type="button" disabled={saving || interactionDisabled} className="min-h-11 text-sm font-semibold text-blue-700" onClick={onBack} aria-label="Back to Work">‹ Back to Work</button>
      </div>}
      {!estimatePracticeOnly && !pricing && <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-2xl text-sm leading-6 text-slate-600">Describe the work, then choose your next step. Nothing is sent from this Draft.</p>
        <span className="w-fit shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">Private Draft</span>
      </div>}

      <div className={pricing ? documentBar : 'sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm'} data-testid="draft-action-bar">
        {pricing ? <h2 ref={jobHeading} tabIndex={-1} className="outline-none min-w-0 flex-1 text-sm font-bold text-slate-900 max-[350px]:text-xs">Scope &amp; Pricing</h2> : <div className="flex min-w-0 flex-col gap-0.5 text-sm">
          {estimatePracticeOnly && <span className="text-xs font-bold text-amber-800">Practice only · Nothing is sent</span>}
          <span className="text-xs text-slate-600">{isChecklistDraft ? 'Inspection Checklist' : totalsTitle}</span>
          {!isChecklistDraft ? <strong className="text-slate-950">{invoiceTotals && <span className="text-sm font-normal">Subtotal </span>}{totalLabel}</strong> : null}
        </div>}
        {!pricing && !isChecklistDraft && (hasUnpricedLines || (showEstimateLaborControls && totals.missingLaborRate)) ? <p className="w-full text-xs font-medium text-amber-800">Total excludes items or labor still needing a price.</p> : null}
        <div className={estimatePracticeOnly ? "flex w-full items-center gap-2 sm:w-auto" : "flex flex-wrap items-center gap-2"}>
        {launchLabel && onLaunch ? (
          <button type="button" onClick={onLaunch} disabled={launchDisabled || launchBusy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50" data-testid="durable-draft-create-output">
            {launchBusy ? <Loader2 className="animate-spin" size={16} /> : <FileText size={16} />}
            {launchBusy ? 'Working…' : launchRecoveryLabel ?? launchLabel}
          </button>
        ) : null}
        <button type="button" onClick={() => {
          if (pricing && !validation.validate('plan')) return;
          if (pricing && !pricing.pendingJob && needsDocument(draft)) setSaveChoice(true);
          else onSave();
        }} disabled={!canSave || saving || interactionDisabled} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-bold text-blue-700 shadow-sm hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50">
          {!pricing && <Save size={16} />}
          {saving ? 'Saving...' : practiceMode ? 'Save practice in this tab' : pricing ? 'Save' : 'Save Draft'}
        </button>
        {pricing ? <button type="button" disabled={interactionDisabled} className="min-h-11 rounded-xl bg-blue-600 px-3 text-sm font-bold text-white"
          onClick={() => { documentActions.current?.focus({preventScroll:true}); documentActions.current?.scrollIntoView({block:'center'}); }}>Preview</button> : actionBarExtra}
        {onDiscardPreparedLaunch ? <button type="button" onClick={onDiscardPreparedLaunch} disabled={launchBusy} className="min-h-11 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-bold text-amber-900 disabled:opacity-50">Discard unused attempt</button> : null}

        </div>
      </div>

      {feedback && <ActionFeedback title={feedback.title} body={feedback.body} tone={feedback.tone} testId={feedback.testId} />}
      {inlineFeedback}

      <fieldset disabled={interactionDisabled} className="contents" aria-label={pricing ? 'Job details' : 'Draft planning fields'}>
      <div className={pricing ? documentCanvas + ' mt-3' : 'contents'}>
      {pricing ? (
        <JobDocumentFields business={previewBusinessName} logo={previewBusinessLogoUrl} draft={draft}
          stage={jobStage} starting={pricing.pendingJob} saving={saving} propertyIssue={propertyIssue}
          customers={customerOptions} disabled={interactionDisabled} onAddCustomer={onAddCustomer}
          addCustomerDisabled={addCustomerDisabled} customerCreationPanel={customerCreationPanel}
          onChange={onChange} onSubjectChange={updateDraftSubject} validation={validation} totalLabel={totalLabel} />
      ) : <section aria-label="Customer and work" className="space-y-4">{detailFields}</section>}

      <section aria-label="Scope and pricing" className="space-y-4 border-t border-slate-200 pt-3">
        {!pricing && <div><h3 className="text-base font-bold text-slate-950">2. Scope &amp; pricing</h3><p className="mt-1 text-sm text-slate-500">{estimatePracticeOnly ? 'Adjust the example quantities and prices, or add your own fictional lines.' : 'Build a work list or start from an inspection checklist.'}</p></div>}
      {!pricing && workFormat}
      {!isChecklistDraft && savedTemplateCount > 0 && !pricing ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4" data-testid="durable-draft-template-guidance">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-950">Saved Work Templates</h3>
              <p className="mt-1 text-xs font-medium text-slate-500">
                {savedTemplateCount} saved template{savedTemplateCount === 1 ? '' : 's'} available.
              </p>
            </div>
            <button
              type="button"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              data-testid="durable-draft-template-picker-toggle"
              disabled={templateSelectionDisabled}
              onClick={() => {
                setTemplatePickerOpen(open => !open);
                setPendingTemplate(null);
                setTemplateFeedback(null);
              }}
            >
              <FileText size={15} />
              Choose template
            </button>
          </div>
          {templateFeedback ? (
            <ActionFeedback
              tone={templateFeedback.tone}
              title={templateFeedback.title}
              body={templateFeedback.body}
              testId="durable-draft-template-feedback"
            />
          ) : null}
          {templatePickerOpen ? (
            templateChoices
          ) : null}
        </div>
      ) : null}

      {isChecklistDraft ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4" data-testid="durable-draft-checklist-scope">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-slate-950">Inspection Checklist</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">The selected checklist is the primary planned scope for this Draft. Findings and report answers start only after the Job is created.</p>
          </div>
          {composerField('Start from', (
            <select
              data-testid="durable-draft-checklist-source"
              className={fieldClass()}
              value={selectedChecklistKey}
              onChange={event => updateChecklistSource(event.target.value)}
            >
              <option value="">Choose an Inspection Checklist...</option>
              {['Home-specific Inspection Checklists', 'Your Inspection Checklists', 'Starter Inspection Checklists'].map(group => {
                const groupOptions = eligibleChecklistOptions.filter(option => option.group_label === group);
                return groupOptions.length > 0 ? (
                  <optgroup key={group} label={group}>
                    {groupOptions.map(option => (
                      <option key={`${option.source_kind}:${option.source_id}`} value={`${option.source_kind}:${option.source_id}`}>
                        {option.source_label}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </select>
          ))}
          {draft.checklist_source ? (
            <div className="mt-3 rounded-xl border border-white bg-white p-3" data-testid="durable-draft-checklist-summary">
              <p className="text-sm font-bold text-slate-900">{draft.checklist_source.source_label}</p>
              <p className="mt-1 text-xs font-semibold text-slate-500">
                {draft.checklist_source.rooms.length} section{draft.checklist_source.rooms.length === 1 ? '' : 's'} / {draft.checklist_source.rooms.reduce((count, room) => count + room.items.length, 0)} checklist item{draft.checklist_source.rooms.reduce((count, room) => count + room.items.length, 0) === 1 ? '' : 's'}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {draft.checklist_source.rooms.slice(0, 4).map(room => (
                  <div key={`${room.room_id}:${room.sort_order}`} className="rounded-lg border border-slate-100 bg-slate-50 p-2">
                    <p className="text-xs font-bold text-slate-800">{room.display_name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{room.items.length} item{room.items.length === 1 ? '' : 's'}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">
              Choose a starter, company, or eligible home-specific Inspection Checklist.
            </div>
          )}
          {selectedChecklist && selectedChecklist.source_updated_at && draft.checklist_source?.source_updated_at !== selectedChecklist.source_updated_at ? (
            <p className="mt-2 text-xs font-semibold text-amber-800">This checklist changed since the Draft snapshot was selected. Review and reselect it before launch.</p>
          ) : null}
        </div>
      ) : (
      <>
      {pricing && bookOpen && canViewPriceBook && <PricingSheet title="Price Book" close={() => setBookOpen(false)}>
        <DraftPriceBookPicker embedded items={priceBookItems} loadState={priceBookLoadState} loadError={priceBookLoadError}
          disabled={interactionDisabled || !canSave} onAddLines={lines => { addPriceBookLines(lines); setBookOpen(false); }} />
      </PricingSheet>}
      {pricing && templatePickerOpen && <PricingSheet title="Use template" close={() => { setTemplatePickerOpen(false); setPendingTemplate(null); }}>
        {templateChoices}
      </PricingSheet>}
      <div className={pricing ? lineSection : 'rounded-2xl border border-slate-200 bg-slate-50 p-4'} data-testid="durable-draft-work-items">
        <div className="mb-3">
          <div>
            <h3 className="text-base font-bold text-slate-950">{workItemsHeading}</h3>
            {pricing && <p className="mt-1 text-sm leading-5 text-slate-700">Price at least one line for an estimate and every line for an invoice. Enter 0 for included work.</p>}
            {pricing ? <div className={lineTools} role="group" aria-label={actionBarExtra ? 'Line item tools and expenses' : 'Line item tools'}>
              <button type="button" onClick={addLine} {...addLineTouch} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg bg-blue-600 px-1 text-sm font-semibold text-white sm:px-2.5"><Plus size={14}/>Add blank line</button>
              {canViewPriceBook && <button type="button" onClick={() => setBookOpen(true)} className="min-h-11 rounded-lg border border-blue-200 bg-white px-2 text-sm font-semibold text-blue-700">Price Book</button>}
              <button type="button" onClick={() => { setPendingTemplate(null); setTemplatePickerOpen(true); }} className="min-h-11 rounded-lg border border-blue-200 bg-white px-2 text-sm font-semibold text-blue-700">Use template</button>
              <JobActionTarget.Provider value={jobActions}>{actionBarExtra}</JobActionTarget.Provider>
            </div> : <p className="mt-1 text-xs leading-5 text-slate-500">{workItemsDescription}</p>}
          </div>
        </div>
        <div className="space-y-3 [&_input]:scroll-mb-32 [&_textarea]:scroll-mb-32" ref={lineContainerRef}>
          {displayedLines.map((line, index) => (
            <WorkComposerLineItemRow
              pricing={inPricing}
              validation={pricing ? validation : undefined}
              writingAssistProps={pricing ? writing : undefined}
              onDuplicate={pricing && draft.line_items.length > index ? () => {
                const copy = duplicateWorkComposerLineDraft(line);
                const next = [...draft.line_items];
                next.splice(index + 1, 0, copy);
                focusAddedLine(copy.id);
                onChange({ ...draft, line_items: next });
              } : undefined}
              hidePrivateDetails={estimatePracticeOnly}
              key={line.id}
              line={line}
              index={index}
              itemLabel={isEstimateIntent ? 'draft estimate' : isInvoiceIntent ? 'invoice' : 'draft'}
              laborMode={draft.labor_mode}
              compactAdvanced
              draftLayout
              isPlaceholder={index === draft.line_items.length}
              advancedDetailsOpen={expandedLineIds.has(line.id)}
              onAdvancedDetailsOpenChange={open => setExpandedLineIds(prev => {
                const next = new Set(prev);
                if (open) next.add(line.id);
                else next.delete(line.id);
                return next;
              })}
              onChange={updates => updateLine(index, updates)}
              onRemove={() => removeLine(index)}
            />
          ))}
        </div>
        {pricing && draft.line_items.length > 0 && <div className="mt-2 flex gap-4">
          <button type="button" {...addLineTouch} onClick={addLine} className="min-h-11 text-sm font-semibold text-blue-700">Add blank line</button>
          {canViewPriceBook && <button type="button" onClick={() => setBookOpen(true)} className="min-h-11 text-sm font-semibold text-blue-700">Add saved item</button>}
        </div>}
        {!pricing && (isInvoiceIntent || draft.line_items.length > 0) ? (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              {...(isInvoiceIntent ? addLineTouch : {})}
              onClick={addLine}
              disabled={isInvoiceIntent && (saving || interactionDisabled)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-blue-700 hover:bg-blue-50 sm:w-auto"
              data-testid="durable-draft-add-line"
            >
              <Plus size={15} aria-hidden="true" />
              {addLineLabel}
            </button>
          </div>
        ) : null}
      </div>

      {!isChecklistDraft && (isEstimateIntent || isInvoiceIntent) && canViewPriceBook && (priceBookLoadState !== 'ready' || priceBookItems.some(item => item.active)) ? (
        <DraftPriceBookPicker
          items={priceBookItems}
          loadState={priceBookLoadState}
          loadError={priceBookLoadError}
          disabled={interactionDisabled || !canSave}
          draftLabel={isInvoiceIntent ? 'Invoice Draft' : 'Draft'}
          onAddLines={addPriceBookLines}
        />
      ) : null}

      {showEstimateLaborControls ? (
        <details ref={laborSettingsRef} open={laborSettingsOpen} onToggle={event => setLaborSettingsOpen(event.currentTarget.open)} className="group rounded-xl border border-slate-200 bg-white p-3" data-testid="durable-draft-estimate-labor-model">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-slate-700">Labor settings <span className="flex items-center gap-2 text-xs font-normal text-slate-500">{draft.labor_rate ? 'Rate entered' : pricing && totals.missingLaborRate ? 'Rate needed' : 'Optional'} <ChevronDown size={16} className="transition group-open:rotate-180" /></span></summary>
          <div className="mt-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-950">{pricing ? 'Labor model' : 'Estimate labor model'}</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">Use an hourly rate for the whole job or track hours on individual items.</p>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Estimate labor model">
              <button
                type="button"
                onClick={() => updateLaborMode('job_total')}
                aria-pressed={draft.labor_mode === 'job_total'}
                data-testid="durable-draft-labor-mode-job-total"
                className={`min-h-11 rounded-lg px-3 py-2 text-sm font-bold transition ${
                  draft.labor_mode === 'job_total'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50'
                }`}
              >
                Job total labor
              </button>
              <button
                type="button"
                onClick={() => updateLaborMode('line_specific')}
                aria-pressed={draft.labor_mode === 'line_specific'}
                data-testid="durable-draft-labor-mode-line-specific"
                className={`min-h-11 rounded-lg px-3 py-2 text-sm font-bold transition ${
                  draft.labor_mode === 'line_specific'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50'
                }`}
              >
                Line-specific labor
              </button>
            </div>
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {composerField('Labor rate', (
              <input
                {...validation.bind('rate')}
                aria-label={pricing ? 'Job labor rate' : 'Draft Estimate labor rate'}
                data-testid="durable-draft-labor-rate"
                className={fieldClass()}
                value={draft.labor_rate}
                inputMode={estimatePracticeOnly ? 'decimal' : undefined}
                onChange={event => onChange({ ...draft, labor_rate: event.target.value })}
                placeholder="$0.00"
              />
            ))}
            {validation.note('rate')}
            {draft.labor_mode === 'job_total' || (pricing && Boolean(draft.job_labor_hours.trim()) && (Number(draft.job_labor_hours) < 0 || !Number.isFinite(Number(draft.job_labor_hours)))) ? (
              composerField('Total labor hours', (
                <input
                  {...validation.bind('jobHours')}
                  aria-label={pricing ? 'Job total labor hours' : 'Draft Estimate total labor hours'}
                  data-testid="durable-draft-job-labor-hours"
                  className={fieldClass()}
                  type="number"
                  min="0"
                  step="0.25"
                  value={draft.job_labor_hours}
                  onChange={event => onChange({ ...draft, job_labor_hours: event.target.value })}
                  placeholder="0"
                />
              ))
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2" data-testid="durable-draft-line-labor-summary">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Line labor hours</p>
                <p className="mt-1 text-sm font-bold text-slate-950">{formatDraftLaborHours(totals.laborHours)} hrs entered</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Use line Type to keep Labor rows distinct from Material, Fee, and Other rows. Material and Other rows can track Labor hrs in More details.
                </p>
              </div>
            )}
            {validation.note('jobHours')}
          </div>
          </div>
        </details>
      ) : null}
      {showEstimateLaborControls && totals.missingLaborRate ? (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Labor hours need a rate. Open Labor settings to include them in the total.</p>
      ) : null}
      {pricing && extraDetails}
      {pricing && <PricingFields validation={validation} value={draft.pricingOptions} change={pricingOptions => onChange({ ...draft, pricingOptions })}
        tools={pricing.tools} subtotal={totals.subtotalCents} />}
      {pricing ? <div className="ml-auto max-w-xs space-y-1 border-t border-slate-200 pt-3 text-sm text-slate-700">
        {draftJobTotalsRows(draft).map(row => <div key={row.label} className={'flex justify-between gap-2 tabular-nums ' + (row.bold ? 'text-base font-bold text-slate-950' : '')}>
          <span>{row.bold && invoiceTotals ? 'Estimate total' : row.label}</span><span>{formatMoney(row.amount)}</span>
        </div>)}
        {invoiceTotals && Number.isFinite(invoiceTotals.total) && <>
          <div className="flex justify-between"><span>Invoice discount</span><span>−{formatMoney(invoiceTotals.discount)}</span></div>
          <div className="flex justify-between"><span>Invoice tax</span><span>{formatMoney(invoiceTotals.tax)}</span></div>
          <div className="flex justify-between text-base font-bold text-slate-950"><span>Invoice total</span><span>{formatMoney(invoiceTotals.total)}</span></div>
        </>}
        {hasUnpricedLines && <p className="text-xs text-amber-800">Total excludes unpriced items.</p>}
      </div> : <WorkComposerTotalsPanel
        title={totalsTitle}
        totalLabel={totalLabel}
        rows={draftJobTotalsRows(draft)}
        priceRequired={hasUnpricedLines}
      />}
      </>
      )}

      </section>
      </div>
      {isEstimateIntent && previewBusinessName !== undefined && <DraftEstimatePreview draft={draft} businessName={previewBusinessName} businessLogoUrl={previewBusinessLogoUrl} customerName={selectedCustomer?.label || 'Customer not selected'} customerAddress={selectedCustomer?.properties.find(property => property.id === selectedPropertyId)?.label} sample={practiceMode} disabled={interactionDisabled} onPreview={onEstimatePreview} />}
      {pricing && <div ref={documentActions} tabIndex={-1} className="scroll-mt-40 scroll-mb-24 outline-none"><PricingActions validation={validation} actions={pricing} draft={draft} business={previewBusinessName} logo={previewBusinessLogoUrl}
        saveChoice={saveChoice} closeSave={() => setSaveChoice(false)}
        customer={selectedCustomer?.savedFallback ? undefined : selectedCustomer?.label} /></div>}
      {pricing && !pricing.pendingJob && <section aria-label="Job actions" className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className="font-bold text-slate-950">Job actions</h3>
          <span className="text-xs font-medium text-slate-600">Plans can’t be closed directly.</span>
        </div>
        <div ref={setJobActions} className="space-y-2 empty:hidden" />
        {pricing.job && draft.line_items.length>0 && <details className="rounded-lg border border-slate-200 px-3 text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-slate-700">Field work · Optional</summary>
          {needsDocument(draft) ? <p className="pb-3">Save document settings as an unsent document before moving on to field work.</p> :
            <button type="button" disabled={interactionDisabled || !canSave}
              className="mb-2 min-h-11 rounded-xl border border-blue-300 bg-white px-3 font-semibold text-blue-800 disabled:opacity-50"
              onClick={()=>validation.validate('plan') && pricing.prepare('job')}>Start field work</button>}
        </details>}
      </section>}
      {!pricing && !practiceMode && !estimatePracticeOnly && <section aria-label="Next step"  className="space-y-4 border-t border-slate-200 pt-5">
        <div><h3 className="text-base font-bold text-slate-950">3. Next step</h3><p className="mt-1 text-sm text-slate-500">Save your progress, or choose what to create when you’re ready.</p></div>
      {isChecklistDraft ? (
        <p className="rounded-xl bg-blue-50 px-3 py-3 text-sm text-blue-950">This checklist creates a Job. You can complete its findings and report after creating it.</p>
      ) : (
        estimatePracticeOnly ? <p className="rounded-xl bg-amber-50 p-3 font-semibold">Practice estimate — no customer delivery or payments.</p> : <DraftOutcomeSelector
          value={draft.intended_output}
          onChange={updateIntent}
          disabled={interactionDisabled}
          invoiceAvailable={invoiceOutputAvailable}
          invoiceUnavailableReason={invoiceOutputUnavailableReason}
        />
      )}
      {draft.intended_output === 'estimate' ? (
        <section aria-label="Estimate outcome details" data-testid="shared-draft-estimate-outcome-panel">
          <button type="button" className="min-h-11 rounded-lg px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50" onClick={() => {
            setLaborSettingsOpen(true);
            laborSettingsRef.current?.scrollIntoView({ block: 'center' });
            laborSettingsRef.current?.querySelector('summary')?.focus({ preventScroll: true });
          }}>Adjust labor settings</button>
        </section>
      ) : null}
      {draft.intended_output === 'job' ? <section aria-label="Job outcome details" data-testid="shared-draft-job-outcome-panel" /> : null}
      {draft.intended_output === 'invoice' ? (
        <section aria-label="Draft Invoice outcome details" data-testid="shared-draft-invoice-outcome-panel" className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          Creating the Invoice makes a draft only and does not send it to the customer.
        </section>
      ) : null}
      </section>}
      </fieldset>

      {!pricing && !draft.intended_output ? (
        <p className="text-sm font-medium text-slate-600" data-testid="durable-draft-launch-guidance">Choose Estimate, Job, or draft Invoice before creating work from this Draft.</p>
      ) : null}
      {launchDisabledReason ? <p className="text-sm font-medium text-amber-800" data-testid="durable-draft-launch-disabled-reason">{launchDisabledReason}</p> : null}

        {!pricing && <button type="button" onClick={onBack} disabled={saving} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
          <X size={16} />
          {practiceMode ? 'Close practice editor' : backLabel}
        </button>}
    </div>
  );
}
