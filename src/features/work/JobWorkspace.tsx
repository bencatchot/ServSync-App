import { JobClosing, type CloseAction } from '../expenses/JobClosing';
import { inspectionCanSaveProgress, inspectionIsClosedJob } from '../jobs/status';
import { savedJobContent } from './savedJobContent';
import { documentBar, JobDocument, JobDocumentBanner, JobContact, SavedJobLines, outline } from './JobDocument';
import { JobDocumentActions, type JobDocumentControls } from './JobDocumentActions';
import { isSimpleServiceJob } from './contractorJobWorkflow';
import { WorkProgress } from './WorkProgress';
import { directInvoice, directState, savedState, useDirectJobs } from './directJobStatus';
import type { ContractorWorkDashboardProps } from './ContractorWorkDashboard';
import type { createPrivateExpenseRenderer } from '../expenses/mountPrivateExpenses';
import { useEffect, useLayoutEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PricingSheet } from './PricingSheet';
import { ArrowLeft, ChevronDown, ChevronRight, Eye, FileText, Plus } from 'lucide-react';
import type {
  ContractorConnectedHomeowner,
  ContractorLocalContact,
  ContractorProfile,
  Estimate,
  Inspection,
  Invoice,
  JobWorkItem,
} from '../../types';
import { formatMoney } from '../../utils/format';
import { getContractorWorkDraft, listContractorWorkDrafts } from '../drafts/durableDraftLaunchApi';
import {
  durableDraftFromRpc,
  durableDraftListRowsToPresentation,
  type DurableDraftListPresentation,
} from '../drafts/durableDraftMappings';
import type { DurableDraftOpenTarget } from '../drafts/durableDraftComposerIntegration';
import type { DurableDraftCompatibilityCapabilities } from '../drafts/durableDraftLaunchTypes';
import { overviewPropertySource, readPlanningProperty, savedPropertySubject } from './planningProperty';
import { contractorInvoiceServiceAddress } from '../invoices/invoicePdfAddress';
import { isComposerDraftJob } from '../jobs/jobRecordSelectors';
import { estimateBillingSummary } from '../estimates/depositWorkflow';
import { billingDifference, canBillApprovedScope, canReviewItemBilling, workAnchor, nextScheduleRow, workRecords, workStep, matchesWorkFilter, workFilters, type WorkFilter } from './workRecords';

export type WorkLocation = { owner: string; selected: string; search: string; filter: WorkFilter;
  editor?: { title: string; recoveryAliases?: string[]; invoiceId?: string; draftId?: string };
};
import type { PortalRefresh } from './documentActivity';
import { PortalActivity } from './PortalActivity';
type Props = {
  portalRefresh: PortalRefresh;
  editing?: boolean;
  expenseHint?: React.ReactNode;
  sendEstimate?: (doc:Estimate) => Promise<void>;
  sendInvoice?: (doc:Invoice) => Promise<boolean>;
  renderExpenses: ReturnType<typeof createPrivateExpenseRenderer>;
  client: SupabaseClient;
  contractor: ContractorProfile;
  logo: string | null | undefined;
  connections: ContractorConnectedHomeowner[];
  locals: ContractorLocalContact[];
  manager: boolean;
  billing: boolean;
  capabilities: DurableDraftCompatibilityCapabilities;
  jobs: Inspection[];
  estimates: Estimate[];
  invoices: Invoice[];
  items: Record<string, JobWorkItem[]>;
  location: WorkLocation;
  navigate: (next: WorkLocation | null) => void;
  start: () => void;
  tools: Pick<ContractorWorkDashboardProps, 'canUseTemplates' | 'canViewPriceBook' | 'canUseServicePlans'
    | 'onOpenTemplates' | 'onOpenCustomPricing' | 'onOpenServicePlans'>;
  documents?: JobDocumentControls;
  closeJob?: (job: Inspection) => Promise<void>;
  localDraftId?: string;
  closingBusy?: boolean;
  reopen?: (job: Inspection) => Promise<void>;
  resume: (target: DurableDraftOpenTarget) => void;
  openJob: (job: Inspection) => void;
  reviewPartial?: (job: Inspection) => void;
  convert: (estimate: Estimate) => void;
  editEstimate: (estimate: Estimate) => void;
  editInvoice: (invoice: Invoice) => void;
  createInvoice: (estimate: Estimate, id: string) => Promise<void>;
  billEstimate: (estimate: Estimate) => Promise<void>;
  canCreateInvoice: boolean;
  busy: boolean;
};
const secondary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-blue-50';
const primary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50';
const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const stageClass = 'w-fit rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800';

export function JobEditorHeader({ title, busy, back }: {
  title?: string;
  busy: boolean;
  back: () => void;
}) {
  return (
    <header className={card + ' flex flex-wrap items-center justify-between gap-3'} data-testid="job-editor-header">
      <h2 className="min-w-0 break-words text-lg font-bold text-slate-950">{title || 'Job details'}</h2>
      <button type="button" className={secondary} disabled={busy} onClick={() => {
        if (window.confirm('Return to the job? Unsaved edits may be lost.')) back();
      }}><ArrowLeft size={16}/> Back to job</button>
    </header>
  );
}

export function JobWorkspace(p: Props) {
  const { client, contractor, capabilities, manager, billing, location, navigate } = p;
  const [drafts, setDrafts] = useState<DurableDraftListPresentation[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sendProblem,setSendProblem] = useState('');
  const [activityKey,setActivityKey] = useState('');
  const [chooser,setChooser] = useState<{key:string;mode:'Preview'|'Send as'}>();
  const [sending,setSending] = useState(false);
  const [reopening,setReopening] = useState(false);
  async function sendSaved(doc:Estimate|Invoice) {
    const invoice = 'invoice_type' in doc;
    if (sending || !doc.homeowner_user_id || doc.local_contact_id || doc.status !== 'draft' ||
      !window.confirm('Send this saved ' + (invoice ? 'invoice' : 'estimate') + ' for ' + formatMoney(doc.total_cents) +
        ' to ' + customer(doc).customerName + ' in ServSync?')) return;
    setSending(true);
    setSendProblem('');
    try {
      const {data,error} = await client.from(invoice ? 'invoices' : 'estimates')
        .select('id,updated_at,status,homeowner_user_id,home_id,total_cents').eq('id',doc.id).eq('contractor_id',contractor.id).single();
      if (error || data?.status !== 'draft' || data.updated_at !== doc.updated_at ||
        data.homeowner_user_id !== doc.homeowner_user_id || data.home_id !== doc.home_id || data.total_cents !== doc.total_cents) {
        setSendProblem('Could not confirm the saved version. Refresh this job before sending.');
        return;
      }
      if (invoice) await p.sendInvoice?.(doc);
      else await p.sendEstimate?.(doc);
    } finally { setSending(false); }
  }
  const [pdfError, setPdfError] = useState(false);
  const [confirmRow, setConfirmRow] = useState('');
  const readDrafts = manager && capabilities.canReadDrafts && capabilities.contractorId === contractor.id;
  useEffect(() => {
    let live = true;
    setFailed(false);
    setDrafts(null);
    if (readDrafts) {
      void listContractorWorkDrafts(client, { statuses: ['active', 'consumed'] })
        .then((data) => {
          if (live) setDrafts(durableDraftListRowsToPresentation(data));
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    }
    return () => {
      live = false;
    };
  }, [client, contractor.id, readDrafts, attempt]);

  const rows = workRecords(
    contractor.id,
    readDrafts ? (drafts ?? []) : [],
    manager ? p.jobs : p.jobs.filter((j) => !isComposerDraftJob(j)),
    manager ? p.estimates : [],
    billing ? p.invoices : [],
  );
  const direct = useDirectJobs(client,contractor.id,rows);
  const row = rows.find((r) => r.aliases.includes(location.selected));
  const { customer, preview } = savedDocuments(p);
  // Financials and saved Work links may resolve after the draft list arrives.
  // Resume by the exact active ID. Never reopen a consumed plan for editing.
  const planningId = !p.editing && row?.draft?.status === 'active' && !row.unavailable && capabilities.canPersistDraft
    ? row.draft.draftId : undefined;
  const {resume: openPlanning} = p;
  useLayoutEffect(() => {
    if (planningId) openPlanning({kind:'durable',draftId:planningId});
  }, [planningId,openPlanning]);
  useLayoutEffect(() => {
    if (p.editing) return;
    const title = document.getElementById('job-overview-title');
    if (!title) return;
    title.focus({ preventScroll: true });
    title.closest('main')?.scrollTo({ top: 0, behavior: 'instant' });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [row?.key,p.editing]);
  const back = !p.editing && location.selected && (
    <button
      type="button"
      className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-700"
      onClick={() => {
        setSendProblem('');
        setPdfError(false);
        setConfirmRow('');
        navigate({ ...location, selected: '' });
      }}
    >
      <ArrowLeft size={16} />
      <span className="sr-only">Back to </span>{location.filter === 'all' && !location.search ? 'Work' : 'results'}
    </button>
  );
  if (readDrafts && !drafts)
    return (
      <section className={card}>
        {back}
        {failed ? (
          <button className={secondary} onClick={() => setAttempt((n) => n + 1)}>
            Couldn’t load work. Retry
          </button>
        ) : (
          <p role="status">Loading work…</p>
        )}
      </section>
    );
  if (location.selected && !row)
    return (
      <section className={card}>
        {back}
        <p role="status">This work is unavailable. Return to the list to check the saved records.</p>
      </section>
    );
  if (planningId) return <p role="status">Opening job…</p>;
  function enter(r: (typeof rows)[number]) {
    const next = {...location,selected:r.key};
    navigate(next);
  }
  const describe = (r: (typeof rows)[number]) => {
    const doc = r.job ?? r.legacy ?? r.estimates[0] ?? r.invoices[0];
    return r.draft?.subjectLabel || (doc ? customer(doc).customerName : '');
  };
  if (!row) {
    const visible = rows
      .map((r) => ({ r, step: workStep(r, p.items[r.job?.id ?? ''] ?? [], billing) }))
      .filter(
        ({ r, step }) =>
          matchesWorkFilter(r, step.attention, location.filter) &&
          [
            r.title, r.draft?.propertyLabel,
            describe(r),
            step.stage,
            ...r.estimates.map((e) => e.title),
            ...r.invoices.map((i) => i.invoice_number + ' ' + i.title),
          ]
            .join(' ')
            .toLowerCase()
            .includes(location.search.trim().toLowerCase()),
      );
    return (
      <section className="space-y-3" data-testid="job-workspace-list">
        <div className={card + ' space-y-3'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-slate-950">Jobs</h2>
            {readDrafts && capabilities.canPersistDraft && (
              <button type="button" className={primary} onClick={p.start}>
                <Plus size={18} aria-hidden /> New Job
              </button>
            )}
          </div>
          <input type="search" value={location.search}
            onChange={(e) => navigate({ ...location, search: e.target.value })}
            aria-label="Search jobs" placeholder="Search jobs, customers or invoices"
            className="min-h-11 w-full min-w-0 rounded-xl border border-slate-300 px-3" />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter jobs">
            {(Object.keys(workFilters) as WorkFilter[]).map(id =>
              <button type="button" key={id} aria-pressed={location.filter === id}
                onClick={() => navigate({ ...location, filter: id })}
                className="min-h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 hover:border-blue-400 aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white">
                {workFilters[id]}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1">
            <span role="status" className="text-sm text-slate-600">{visible.length} {visible.length === 1 ? 'job' : 'jobs'}</span>
            {(p.tools.canUseTemplates || p.tools.canViewPriceBook || p.tools.canUseServicePlans) && <details className="text-right">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-blue-700">Work tools</summary>
              <div className="flex flex-wrap justify-end gap-2">
                {p.tools.canUseTemplates && <button className={secondary} onClick={p.tools.onOpenTemplates}>Templates</button>}
                {p.tools.canViewPriceBook && <button className={secondary} onClick={p.tools.onOpenCustomPricing}>Price Book</button>}
                {p.tools.canUseServicePlans && <button className={secondary} onClick={p.tools.onOpenServicePlans}>Service Plans</button>}
              </div>
            </details>}
          </div>
        </div>
        {!visible.length && <p className={card}>No matching work.</p>}
        {visible.map(({ r, step }) => (
          <button
            key={r.key}
            className={card + ' flex w-full items-center justify-between gap-2 text-left hover:border-blue-400'}
            onClick={() => enter(r)}
          >
            <span className="grid min-w-0 gap-1 break-words">
              <span className={stageClass}>{savedState(r,direct.data)?.closed ? 'Closed' : (directState(r,direct.data)?.closed ? 'Closed · ' : '') + step.stage}</span>
              <strong>{r.title || 'Untitled work'}</strong>
              <span className="text-sm text-slate-600">
                {describe(r)}
                {r.unlinked && workAnchor(r)?.kind !== 'draft' ? (r.estimates.length ? ' · No linked job' : ' · Unlinked invoice') : ''}
              </span>
              <span className="text-sm font-semibold text-blue-700">{savedState(r,direct.data)?.closed ? "Review closed job" : step.label}</span>
            </span>
            <ChevronRight className="shrink-0 text-slate-400" size={18} />
          </button>
        ))}
      </section>
    );
  }
  const { job, estimates, invoices, draft, legacy } = row;
  const decision = directState(row,direct.data);
  const progress = savedState(row,direct.data);
  const estimate = estimates[0];
  const step = workStep(row, p.items[job?.id ?? ''] ?? [], billing);
  const schedule = step.action === 'schedule' && nextScheduleRow(estimate, invoices);
  const approved = billing && estimate?.status === 'accepted' && !row.unavailable;
  const summary = approved ? estimateBillingSummary(estimate, invoices) : null;
  const whole = approved && p.canCreateInvoice && canBillApprovedScope(row, p.invoices, p.items[job?.id ?? ''] ?? []);
  const scope = manager || job ? workAnchor(row) : null;
  const propertySource = readDrafts ? overviewPropertySource(row) : null;
  const resume = draft
    ? () => p.resume({ kind: 'durable', draftId: draft.draftId })
    : legacy && capabilities.canImportLegacyDraft
      ? () => p.resume({ kind: 'legacy', inspectionId: legacy.id })
      : null;
  const content = manager ? savedJobContent(row, p.items[job?.id ?? ''] ?? []) : null;
  const openFieldJob = job && !row.unavailable && !p.editing && inspectionCanSaveProgress(job);
  const pendingItems = job && p.items[job.id]?.some(item=>item.completion_status==='open');
  const closeField = p.closeJob;
  const closing:CloseAction|undefined = decision && !decision.closed && direct.data?.can_change
    ? {title:row.title,busy:direct.saving || p.busy,confirm:()=>direct.change(decision)}
    : job && openFieldJob && closeField && isSimpleServiceJob(job) && job.contractor_id===contractor.id &&
      !job.report_storage_path && job.updated_at && job.job_status && job.id!==p.localDraftId
      ? {title:row.title,busy:Boolean(p.busy || p.closingBusy),confirm:()=>closeField(job),
        warning:[pendingItems && 'Some work items are open. Check Job details before closing.',
          Boolean(estimate?.payment_schedule_items?.length) && 'Review scheduled billing separately.'].filter(Boolean).join(' ')}
      : undefined;
  const managedTools = scope && p.renderExpenses(scope.kind, scope.id, p.contractor.id, row.aliases, true,
    row.unavailable ? undefined : row,closing,
    readDrafts && job && progress?.job===job.id && row.aliases.filter(a=>a.startsWith('draft:')).length===1
      ? {draft:progress.draft, job:job.id, company:contractor.id, items:p.items[job.id]} : undefined);
  const stage = decision?.closed ? 'Closed' : step.stage;
  const docs = [...estimates, ...invoices];
  const priceSource = row.unavailable
    ? undefined
    : estimates.length === 1
      ? estimate
      : !estimate && invoices.length === 1 && invoices[0].invoice_type === 'total'
        ? invoices[0]
        : undefined;
  const editable = docs.filter(
    (doc) => doc.status === 'draft' && ('invoice_type' in doc ? billing : capabilities.canLaunchEstimate),
  );
  const actions = (
    <>
      {managedTools || (scope && p.expenseHint)}
      {progress?.job && job && openFieldJob && direct.data?.can_change && p.documents && (
        <WorkProgress busy={direct.saving || p.busy} key={progress.revision}
          items={(p.items[job.id]??[]).filter(i=>i.inspection_id===job.id && i.contractor_id===contractor.id &&
            i.source_type==='work_draft_item' && i.completion_status==='open' && i.billing_status==='unbilled' &&
            i.billable && !i.approval_required && !i.reserved_invoice_id && !i.invoiced_invoice_id)
            .map(i=>({id:i.id,title:i.title,quantity:i.quantity,price:i.unit_price_cents}))}
          complete={id=>direct.move(progress,'complete_work:'+id,async()=>{await p.documents?.reload();})}/>
      )}
      {job && direct.failed && row.key.startsWith('draft:') && <button type="button" className="job-link" onClick={direct.refresh}>Check work status</button>}
      {!managedTools && closing && <JobClosing key={row.key} action={closing} />}
      {openFieldJob && !closing && closeField && (
        <p className="text-sm font-medium text-slate-700">
          {job && isSimpleServiceJob(job)
            ? 'Review saved work in Job details to close this job.'
            : 'Finish the checklist and report in Job details to complete this job.'}
        </p>
      )}
      {!job && estimate && !row.unavailable && !legacy && (
        <p className="text-sm text-slate-700">An estimate by itself can’t be closed as a job.</p>
      )}
      {!p.editing &&
        job &&
        p.reopen &&
        billing &&
        !row.unavailable &&
        job.status === 'draft' &&
        job.job_status === 'completed' &&
        !job.report_storage_path &&
        isSimpleServiceJob(job) &&
        ((progress?.job===job.id && direct.data?.can_change) || invoices.some((i) => i.job_id === job.id && i.status === 'draft')) && (
          <button
            type="button"
            disabled={p.busy || reopening}
            className={primary + ' job-reopen'}
            onClick={async () => {
              if (
                reopening ||
                !p.reopen ||
                !window.confirm(
                  'Reopen this completed job for field work? Its invoices and payments will stay unchanged.',
                )
              )
                return;
              setReopening(true);
              try {
                await p.reopen(job);
              } finally {
                setReopening(false);
              }
            }}
          >
            Reopen job
          </button>
        )}
      {job && inspectionIsClosedJob(job) && job.job_status === 'completed' && (
        <p className="text-sm font-semibold text-emerald-800">Job closed · Billing is separate</p>
      )}
      {directInvoice(row) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          {decision ? (
            <>
              <span role="status" className="text-sm font-bold">
                {decision.closed ? 'Job closed' : 'Job open'}
              </span>
              {decision.closed && direct.data?.can_change && (
                <button
                  type="button"
                  className={primary + ' job-reopen'}
                  disabled={direct.saving || p.busy}
                  onClick={() => {
                    if (
                      window.confirm('Reopen this job? Invoice, payment and expense records will stay unchanged.')
                    )
                      void direct.change(decision);
                  }}
                >
                  {direct.saving ? 'Saving…' : 'Reopen job'}
                </button>
              )}
            </>
          ) : direct.failed || direct.data ? (
            <>
              <span role="status" className="text-sm">
                Job status unavailable.
              </span>
              <button type="button" className={secondary} onClick={direct.refresh}>
                Refresh status
              </button>
            </>
          ) : (
            <span role="status">Checking job status…</span>
          )}
        </div>
      )}

      {job && (
        <button
          type="button"
          className="job-link"
          onClick={() => {
            navigate({ ...location, editor: { title: row.title, recoveryAliases: row.aliases } });
            p.openJob(job);
          }}
        >
          Job details
        </button>
      )}
      {!p.editing && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700 empty:hidden">
          {schedule ? (
            <>
              <p className="font-bold">{step.label}</p>
              <p className="text-sm">{schedule.due_trigger || 'Timing to be confirmed'}</p>
              {p.canCreateInvoice &&
                (confirmRow !== schedule.id ? (
                  <button className={primary} onClick={() => setConfirmRow(schedule.id)}>
                    Review {schedule.invoice_type === 'total' ? '' : schedule.invoice_type + ' '}invoice
                  </button>
                ) : (
                  <div className="space-y-2">
                    <p>
                      Create an unsent invoice for {formatMoney(schedule.calculated_amount_cents)}? Nothing will be
                      sent.
                    </p>
                    <button
                      disabled={p.busy}
                      className={primary}
                      onClick={() => {
                        setConfirmRow('');
                        void p.createInvoice(estimate, schedule.id);
                      }}
                    >
                      Create unsent invoice
                    </button>
                    <button className={secondary} onClick={() => setConfirmRow('')}>
                      Cancel
                    </button>
                  </div>
                ))}
            </>
          ) : step.action === 'convert' && capabilities.canLaunchJob ? (
            <button className={primary} disabled={p.busy} onClick={() => p.convert(estimate)}>
              Start field work from accepted estimate
            </button>
          ) : (
            (draft || legacy || (step.attention && !editable.length)) && (
              <p className="font-semibold">
                {draft?.status === 'active' ? 'Add work details or prepare an estimate' : step.label}
              </p>
            )
          )}
          {resume && (
            <button className={primary} onClick={resume}>
              {row.unavailable ? 'Review saved work' : 'Open saved work'}
            </button>
          )}
        </div>
      )}
    </>
  );
  const kindOf = (doc: Estimate | Invoice) =>
    'invoice_type' in doc
      ? doc.invoice_type === 'total'
        ? 'invoice'
        : doc.invoice_type + ' invoice'
      : 'estimate';
  const statusOf = (doc: Estimate | Invoice) =>
    doc.status === 'draft'
      ? 'Unsent'
      : !doc.homeowner_user_id && ['sent', 'viewed'].includes(doc.status)
        ? 'Issued'
        : doc.status.replace('_', ' ');
  const sendable = docs.filter(
    (doc) =>
      !row.unavailable &&
      doc.status === 'draft' &&
      doc.homeowner_user_id &&
      !doc.local_contact_id &&
      p.connections.some((c) => c.homeowner_user_id === doc.homeowner_user_id && c.status === 'active') &&
      ('invoice_type' in doc ? p.sendInvoice : p.sendEstimate),
  );
  const editButton = (doc: Estimate | Invoice) => {
    const invoice = 'invoice_type' in doc;
    if (p.editing || doc.status !== 'draft' || !(invoice ? billing : capabilities.canLaunchEstimate)) return null;
    return (
      <button
        className="job-link"
        onClick={() => {
          navigate({
            ...location,
            editor: {
              title: row.title,
              recoveryAliases: row.aliases,
              invoiceId: invoice ? doc.id : undefined,
              draftId: invoice && scope?.kind === 'draft' ? scope.id : undefined,
            },
          });
          if (invoice) p.editInvoice(doc);
          else p.editEstimate(doc);
        }}
      >
        Edit {kindOf(doc)}
      </button>
    );
  };
  const buttons = (mode: 'Preview' | 'Send as') => {
    const options = mode === 'Preview' ? docs : sendable;
    return (
      <button
        type="button"
        className={mode === 'Preview' || !options.length ? outline : primary}
        disabled={!options.length || (mode === 'Send as' && (sending || p.busy))}
        aria-haspopup="dialog"
        onClick={() => setChooser({ key: row.key, mode })}
      >
        {mode === 'Preview' && <Eye size={15} />}
        {mode}
      </button>
    );
  };
  const activityOpen = activityKey === row.key;
  const documents = (
    <>
      <div className="job-doc-heading">
        <div>
          <h3>Customer documents</h3>
          {docs.length ? (
            <button
              type="button"
              aria-expanded={activityOpen}
              aria-label="Activity, billing and document details"
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700"
              onClick={() => setActivityKey(activityOpen ? '' : row.key)}
            >
              {docs.length === 1 ? statusOf(docs[0]) : docs.length + ' documents'} · Details{' '}
              <ChevronDown size={13} />
            </button>
          ) : (
            <p className="text-xs text-slate-600">No documents</p>
          )}
        </div>
        {buttons('Preview')}
        {buttons('Send as')}
      </div>
      {chooser?.key === row.key && (
        <PricingSheet title={chooser.mode} close={() => setChooser(undefined)}>
          {(chooser.mode === 'Preview' ? docs : sendable).map((doc) => {
            const kind = kindOf(doc);
            const label = chooser.mode === 'Preview' && kind === 'deposit invoice' ? 'View' : chooser.mode;
            return (
              <div key={kind + doc.id} className="mb-4 space-y-2 border-b pb-4">
                <p className="break-words text-sm">
                  {'invoice_type' in doc && doc.invoice_number} {doc.title} · {statusOf(doc)} ·{' '}
                  {formatMoney(doc.total_cents)}
                </p>
                <button
                  className={outline}
                  type="button"
                  disabled={sending || (chooser.mode !== 'Preview' && p.busy)}
                  onClick={() => {
                    setChooser(undefined);
                    if (chooser.mode === 'Preview') void preview(doc, setPdfError);
                    else void sendSaved(doc);
                  }}
                >
                  {label} {kind}
                </button>
              </div>
            );
          })}
        </PricingSheet>
      )}
      {sendProblem && <p role="alert">{sendProblem}</p>}
      {pdfError && <p role="alert">Couldn’t preview this document. Try again.</p>}
      {billing &&
        p.canCreateInvoice &&
        p.reviewPartial &&
        job &&
        canReviewItemBilling(row, p.items[job.id] ?? [], p.invoices) && (
          <button
            type="button"
            disabled={p.busy}
            className={secondary + ' mt-3'}
            onClick={() => p.reviewPartial?.(job)}
          >
            Review partial invoice
          </button>
        )}

      {docs.length > 0 && (
        <div hidden={!activityOpen} key={row.key} className="mt-3">
          <h4 className="font-bold">Activity, billing &amp; document details</h4>
          {summary && (
            <section className={card + ' space-y-2'} aria-label="Approved pricing">
              <h3 className="font-bold">Approved estimate · {formatMoney(estimate.total_cents)}</h3>
              <p className="text-sm text-slate-600">
                Approval applies to this estimate. Invoice edits leave it unchanged.
              </p>
              <p className="text-sm">
                Invoices including unsent {formatMoney(summary.amountInvoicedCents)} · Paid{' '}
                {formatMoney(summary.amountPaidCents)}
              </p>
              <p className="text-sm">Remaining after payments {formatMoney(summary.remainingEstimateCents)}</p>
              {!!estimate.payment_schedule_items?.length && (
                <p className="text-sm">Unbilled schedule {formatMoney(summary.remainingScheduledCents)}</p>
              )}
              {whole && (
                <button
                  className={secondary}
                  disabled={p.busy}
                  onClick={() => {
                    if (
                      window.confirm('Create an unsent invoice from the approved estimate? Nothing will be sent.')
                    )
                      void p.billEstimate(estimate);
                  }}
                >
                  Create invoice from approved estimate
                </button>
              )}
            </section>
          )}
          {docs.map((doc) => {
            const invoice = 'invoice_type' in doc;
            const kind = kindOf(doc);
            return (
              <article className="mt-3 space-y-2 border-t pt-3" key={kind + doc.id}>
                <p className="break-words font-semibold">
                  {doc.title || kind} · {formatMoney(doc.total_cents)}
                </p>
                <p className="text-sm capitalize text-slate-600">
                  {statusOf(doc)} {invoice && doc.invoice_number}
                </p>
                {editable.length > 1 && editButton(doc)}
                <PortalActivity
                  key={kind + doc.id + doc.updated_at}
                  client={client}
                  doc={doc}
                  refresh={p.portalRefresh}
                />
                <JobDocumentActions
                  key={doc.id + doc.updated_at}
                  doc={doc}
                  local={customer(doc).local}
                  company={contractor.id}
                  client={client}
                  controls={billing && !row.unavailable ? p.documents : undefined}
                  disabled={Boolean(p.editing || p.busy || sending || reopening)}
                />
                {invoice && approved && billingDifference(estimate, doc) && (
                  <p className="text-sm text-slate-700">{billingDifference(estimate, doc)}</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
  return (
    <section className="pricing-editor job-frame" data-testid="job-workspace-overview">
      <div className={documentBar}>
        {back}
        <span role="status" className="ml-auto mr-1 text-xs font-semibold text-teal-700">
          {stage}
        </span>
        {editable.length === 1 ? (
          editButton(editable[0])
        ) : (
          <button type="button" className={outline} disabled>
            Save
          </button>
        )}
      </div>
      <JobDocument actions={actions} documents={documents}>
        <section aria-label="Customer and work">
          <JobDocumentBanner
            business={contractor.business_name}
            logo={p.logo}
            stage={stage}
            title={row.title || 'Untitled work'}
          />
          <JobContact
            customer={describe(row)}
            property={
              propertySource ? (
                <OverviewProperty
                  key={row.key}
                  client={client}
                  source={propertySource}
                  contractorId={contractor.id}
                  locals={p.locals}
                  connections={p.connections}
                />
              ) : (
                '—'
              )
            }
          />
          <div className="job-scope">
            <h3 className="font-bold">Scope of work</h3>
            <p>{content?.scope || '—'}</p>
          </div>
          {row.unlinked && scope?.kind !== 'draft' && <p>{estimate ? 'No linked job.' : 'Unlinked invoice.'}</p>}
          {row.unavailable && (
            <p role="status">A saved link is missing or inconsistent. Related work has been kept separate.</p>
          )}
        </section>
        <section aria-label="Scope and pricing">
          <SavedJobLines content={content} pricing={priceSource} />
          <div className="job-details">
            <span className="job-read-label">{job ? 'Work items' : 'Saved work'}</span>
            <div className="job-sums">
              {priceSource && (
                <>
                  {!!priceSource.material_total_cents && (
                    <div>
                      <span>Materials</span>
                      <span>{formatMoney(priceSource.material_total_cents)}</span>
                    </div>
                  )}
                  {!!priceSource.labor_total_cents && (
                    <div>
                      <span>Labor</span>
                      <span>{formatMoney(priceSource.labor_total_cents)}</span>
                    </div>
                  )}
                  {!!priceSource.fee_total_cents && (
                    <div>
                      <span>Fees</span>
                      <span>{formatMoney(priceSource.fee_total_cents)}</span>
                    </div>
                  )}
                  {!!priceSource.other_total_cents && (
                    <div>
                      <span>Other</span>
                      <span>{formatMoney(priceSource.other_total_cents)}</span>
                    </div>
                  )}
                  {'discount_cents' in priceSource && !!priceSource.discount_cents && (
                    <div>
                      <span>Discount</span>
                      <span>−{formatMoney(priceSource.discount_cents)}</span>
                    </div>
                  )}
                  {!!priceSource.tax_cents && (
                    <div>
                      <span>Tax</span>
                      <span>{formatMoney(priceSource.tax_cents)}</span>
                    </div>
                  )}
                </>
              )}
              {priceSource ? (
                <div className="job-total">
                  <span>{estimate ? 'Estimate' : 'Invoice'} total</span>
                  <span>{formatMoney(priceSource.total_cents)}</span>
                </div>
              ) : (
                <p className="py-2 text-right">
                  {docs.length ? 'See individual document totals' : 'No document total'}
                </p>
              )}
            </div>
          </div>
        </section>
      </JobDocument>
    </section>
  );
}

type DocumentContext = Pick<Props, 'contractor' | 'connections' | 'locals' | 'logo'>;

type PropertyProps = Pick<Props, 'client' | 'locals' | 'connections'> & {
  contractorId: string;
  source: string | Inspection | Estimate | Invoice;
};

function OverviewProperty({ client, contractorId, source, locals, connections }: PropertyProps) {
  const [address, setAddress] = useState<{serviceLabel:string;serviceAddress:string}>();
  useLayoutEffect(() => {
    let live = true;
    setAddress(undefined);
    async function load() {
      let subject;
      if (typeof source === 'string') {
        const { draft } = await getContractorWorkDraft(client, source);
        if (!live || draft.contractor_id !== contractorId || draft.status !== 'active') return '';
        subject = durableDraftFromRpc(draft).subject;
      } else {
        subject = savedPropertySubject(source, contractorId);
      }
      if (!subject) return '';
      return readPlanningProperty(client, contractorId, subject);
    }
    void load().then(value => { if (live && value) setAddress(value); }).catch(()=>{});
    return () => { live = false; };
  }, [client, contractorId, source, connections, locals]);
  return address && (address.serviceLabel || address.serviceAddress) ? <div data-testid="job-overview-property">
    <strong>{address.serviceLabel}</strong>
    {address.serviceAddress && <p className="whitespace-pre-line text-sm text-slate-600">{address.serviceAddress}</p>}
  </div> : <>—</>;
}

function savedDocuments(p: DocumentContext) {
  const { contractor } = p;
  const customer = (d: Estimate | Invoice | Inspection) => {
    const connection = p.connections.find(
      (c) => c.homeowner_user_id === d.homeowner_user_id && c.status === 'active',
    );
    const local = p.locals.find((c) => c.id === d.local_contact_id && c.contractor_id === contractor.id);
    return { customerName: connection?.display_name || local?.display_name || 'Customer', connection, local };
  };
  async function preview(doc: Estimate | Invoice, setPdfError: (value: boolean) => void) {
    setPdfError(false);
    const { connection, local, customerName } = customer(doc);
    const service = contractorInvoiceServiceAddress(doc, connection, local);
    const context = { contractorName: contractor.business_name, contractorLogoUrl: p.logo, customerName };
    try {
      const pdf = await import('../../utils/pdfDocuments');
      if ('invoice_type' in doc) {
        await pdf.previewInvoicePdf(doc, {
          ...context,
          ...service,
          contractorEmail: contractor.email,
          contractorPhone: contractor.phone,
          contractorAddress: [contractor.city, contractor.state, contractor.zip_code]
            .filter(Boolean)
            .join(', '),
        });
      } else await pdf.previewEstimatePdf(doc, {
        ...context, documentLabel: doc.status === 'draft' ? 'Estimate' : undefined,
        customerAddress: service.serviceAddress || service.serviceLabel,
      });
    } catch {
      setPdfError(true);
    }
  }
  return { customer, preview };
}

export function SavedDocumentTools({
  doc,
  children,
  context,
}: {
  doc: Estimate | Invoice;
  children?: React.ReactNode;
  context: DocumentContext;
}) {
  const [error, setError] = useState(false);
  return (
    <aside className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-white p-3">
      <button
        type="button"
        className={secondary}
        onClick={() => void savedDocuments(context).preview(doc, setError)}
      >
        <FileText size={16} />
        Preview saved {'invoice_type' in doc ? 'invoice' : 'estimate'}
      </button>
      <p className="text-sm text-slate-600">
        Preview shows the last saved version.
      </p>
      {children}
      {error && <p role="alert">Couldn’t preview this document. Try again.</p>}
    </aside>
  );
}


export function SavedInvoiceTools({context: documentContext, workspace, invoices, editingInvoiceId,
  invoiceDraft, operationalInspections, estimates, renderPrivateExpenses}: {
    context: DocumentContext;
    workspace: WorkLocation;
    invoices: Invoice[];
    editingInvoiceId: string | null;
    invoiceDraft: {job_id: string; estimate_id: string};
    operationalInspections: Inspection[];
    estimates: Estimate[];
    renderPrivateExpenses: ReturnType<typeof createPrivateExpenseRenderer>;
}) {
  const { contractor } = documentContext;
  const saved = invoices.find(i=>i.id===editingInvoiceId && i.contractor_id===contractor.id);
  if (!saved || (saved.job_id ?? '') !== (invoiceDraft.job_id ?? '') || (saved.estimate_id ?? '') !== (invoiceDraft.estimate_id ?? '')) return null;
  const job = operationalInspections.find(j=>j.id===saved.job_id && j.contractor_id===contractor.id);
  const source = estimates.find(e=>e.id===saved.estimate_id && e.contractor_id===contractor.id);
  if (saved.job_id && saved.estimate_id && !(source?.status==='accepted' && job && source.inspection_id===job.id && job.estimate_id===source.id)) return null;
  return <SavedDocumentTools doc={saved} context={documentContext}>
    {job ? renderPrivateExpenses('job',job.id,contractor.id) : source ? renderPrivateExpenses('estimate',source.id,contractor.id) :
      !saved.job_id && !saved.estimate_id && workspace.editor?.invoiceId===saved.id && workspace.editor.draftId
        ? renderPrivateExpenses('draft',workspace.editor.draftId,contractor.id)
        : null}
  </SavedDocumentTools>;
}
