import { LocalEstimateDeliveryPanel } from '../estimates/LocalEstimateDeliveryPanel';
import { LocalInvoiceDeliveryPanel } from '../invoices/LocalInvoiceDeliveryPanel';
import type { createPrivateExpenseRenderer } from '../expenses/mountPrivateExpenses';
import { useEffect, useLayoutEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowLeft, ChevronRight, FileText, Plus } from 'lucide-react';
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
import { DurableExpenseDrawer } from '../expenses/DurableExpenseDrawer';
import { isComposerDraftJob } from '../jobs/jobRecordSelectors';
import { estimateBillingSummary } from '../estimates/depositWorkflow';
import { billingDifference, canBillApprovedScope, expenseAnchor, nextScheduleRow, workRecords, workStep } from './workRecords';

export type WorkLocation = { owner: string; selected: string; search: string; attention: boolean;
  editor?: { title: string; recoveryAliases?: string[]; invoiceId?: string; draftId?: string };
};
type Props = {
  client: SupabaseClient;
  contractor: ContractorProfile;
  logo: string | null | undefined;
  connections: ContractorConnectedHomeowner[];
  locals: ContractorLocalContact[];
  userId: string;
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
  resume: (target: DurableDraftOpenTarget) => void;
  openJob: (job: Inspection) => void;
  convert: (estimate: Estimate) => void;
  editEstimate: (estimate: Estimate) => void;
  editInvoice: (invoice: Invoice) => void;
  createInvoice: (estimate: Estimate, id: string) => Promise<void>;
  billEstimate: (estimate: Estimate) => Promise<void>;
  reload: () => Promise<void>;
  sendEstimate: (estimate: Estimate) => Promise<void>;
  sendInvoice: (invoice: Invoice) => Promise<boolean>;
  sending: boolean;
  estimateSend: {disabled: boolean; reason: string};
  invoiceSend: {disabled: boolean; reason: string};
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
        if (window.confirm('Return to the job overview? Unsaved edits may be lost. Recorded expenses will remain.')) back();
      }}><ArrowLeft size={16}/> Job overview</button>
    </header>
  );
}

export function JobWorkspace(p: Props) {
  const { client, contractor, capabilities, manager, billing, location, navigate } = p;
  const [drafts, setDrafts] = useState<DurableDraftListPresentation[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
  const row = rows.find((r) => r.aliases.includes(location.selected));
  const { customer, preview } = savedDocuments(p);
  useLayoutEffect(() => {
    const title = document.getElementById('job-overview-title');
    if (!title) return;
    title.focus({ preventScroll: true });
    title.closest('main')?.scrollTo({ top: 0, behavior: 'instant' });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [row?.key]);
  const back = (
    <button
      type="button"
      className={secondary}
      onClick={() => {
        setPdfError(false);
        setConfirmRow('');
        navigate(location.selected ? { ...location, selected: '' } : null);
      }}
    >
      <ArrowLeft size={16} />
      {location.selected ? 'All jobs' : 'Work overview'}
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
  const describe = (r: (typeof rows)[number]) => {
    const doc = r.job ?? r.legacy ?? r.estimates[0] ?? r.invoices[0];
    return r.draft?.subjectLabel || (doc ? customer(doc).customerName : '');
  };
  if (!row) {
    const visible = rows
      .map((r) => ({ r, step: workStep(r, p.items[r.job?.id ?? ''] ?? [], billing) }))
      .filter(
        ({ r, step }) =>
          (!location.attention || step.attention) &&
          [
            r.title,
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
        <div className="flex flex-wrap justify-between gap-2">
          {back}
          {readDrafts && capabilities.canPersistDraft && (
            <button className={primary} onClick={p.start}>
              <Plus size={16} />
              New Job
            </button>
          )}
        </div>
        <div className={card}>
          <h2 className="text-xl font-bold text-slate-950">Jobs</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            <input
              type="search"
              value={location.search}
              onChange={(e) => navigate({ ...location, search: e.target.value })}
              aria-label="Search jobs"
              placeholder="Search jobs, customers or invoices"
              className="min-h-11 w-full min-w-0 flex-1 basis-64 rounded-xl border border-slate-300 px-3"
            />
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={location.attention}
                onChange={(e) => navigate({ ...location, attention: e.target.checked })}
              />
              Needs attention
            </label>
          </div>
        </div>
        {!visible.length && <p className={card}>No matching work.</p>}
        {visible.map(({ r, step }) => (
          <button
            key={r.key}
            className={card + ' flex w-full items-center justify-between gap-2 text-left hover:border-blue-400'}
            onClick={() => navigate({ ...location, selected: r.key })}
          >
            <span className="grid min-w-0 gap-1 break-words">
              <span className={stageClass}>{step.stage}</span>
              <strong>{r.title || 'Untitled work'}</strong>
              <span className="text-sm text-slate-600">
                {describe(r)}
                {r.unlinked && expenseAnchor(r)?.kind !== 'draft' ? (r.estimates.length ? ' · No linked job' : ' · Unlinked invoice') : ''}
              </span>
              <span className="text-sm font-semibold text-blue-700">{step.label}</span>
            </span>
            <ChevronRight className="shrink-0 text-slate-400" size={18} />
          </button>
        ))}
      </section>
    );
  }
  const { job, estimates, invoices, draft, legacy } = row;
  const planning = draft?.status === 'active' && !draft.intendedOutput && capabilities.canPersistDraft;
  const estimate = estimates[0];
  const step = workStep(row, p.items[job?.id ?? ''] ?? [], billing);
  const schedule = step.action === 'schedule' && nextScheduleRow(estimate, invoices);
  const approved = billing && estimate?.status === 'accepted' && !row.unavailable;
  const summary = approved ? estimateBillingSummary(estimate, invoices) : null;
  const whole = approved && p.canCreateInvoice && canBillApprovedScope(row, p.invoices, p.items[job?.id ?? ''] ?? []);
  const scope = manager || job ? expenseAnchor(row) : null;
  const propertySource = readDrafts ? overviewPropertySource(row) : null;
  const resume = draft
    ? () => p.resume({ kind: 'durable', draftId: draft.draftId })
    : legacy && capabilities.canImportLegacyDraft
      ? () => p.resume({ kind: 'legacy', inspectionId: legacy.id })
      : null;
  return (
    <section className="space-y-4" data-testid="job-workspace-overview">
      {planning ? <div className="flex items-center justify-between">
        {back}
        <span className={stageClass}>Planning</span>
      </div> : back}
      <div className={card}>
        {!planning && <span className={stageClass}>{step.stage}</span>}
        <h2 tabIndex={-1} id="job-overview-title" className={(planning ? '' : 'mt-2 ') + 'break-words text-xl font-bold text-slate-950'}>
          {row.title || 'Untitled work'}
        </h2>
        <p className="break-words text-sm text-slate-600">{describe(row)}</p>
        {propertySource && (
          <OverviewProperty key={row.key} client={client} source={propertySource}
            contractorId={contractor.id} locals={p.locals} connections={p.connections} />
        )}
        {row.unlinked && scope?.kind !== 'draft' && (
          <p>
            {estimate
              ? 'No linked job. Costs stay with this estimate.'
              : 'Unlinked invoice. No job costs are attached.'}
          </p>
        )}
        {row.unavailable && (
          <p role="status">A saved link is missing or inconsistent. Related work has been kept separate.</p>
        )}
        {planning && draft ? (
          <div className="mt-4">
            <button type="button" className={primary + ' w-full sm:w-auto'}
              onClick={() => p.resume({ kind: 'durable', draftId: draft.draftId })}>
              Scope &amp; Pricing
            </button>
          </div>
        ) : <div className="mt-4 space-y-2 rounded-xl bg-blue-50 p-3">
          <h3 className="text-xs font-bold uppercase tracking-wide text-blue-700">Next action</h3>
          {schedule ? (
            <>
              <p className="font-bold">{step.label}</p>
              <p className="text-sm">{schedule.due_trigger || 'Timing to be confirmed'}</p>
              {p.canCreateInvoice &&
                (confirmRow !== schedule.id ? (
                  <button className={primary} onClick={() => setConfirmRow(schedule.id)}>
                    Review scheduled amount
                  </button>
                ) : (
                  <div className="space-y-2">
                    <p>
                      Create a draft for {formatMoney(schedule.calculated_amount_cents)}? Nothing will be sent.
                    </p>
                    <button
                      disabled={p.busy}
                      className={primary}
                      onClick={() => {
                        setConfirmRow('');
                        void p.createInvoice(estimate, schedule.id);
                      }}
                    >
                      Create draft invoice
                    </button>
                    <button className={secondary} onClick={() => setConfirmRow('')}>
                      Cancel
                    </button>
                  </div>
                ))}
            </>
          ) : step.action === 'convert' && capabilities.canLaunchJob ? (
            <button className={primary} disabled={p.busy} onClick={() => p.convert(estimate)}>
              Create job from accepted estimate
            </button>
          ) : (
            <p className="font-bold">{draft?.status === 'active' ? 'Add work details or prepare an estimate' : step.label}</p>
          )}
          {resume && (
            <button className={primary} onClick={resume}>
              {row.unavailable ? 'Review draft' : 'Open draft'}
            </button>
          )}
          {job && (
            <button className={secondary} onClick={() => {
              navigate({ ...location, editor: { title: row.title, recoveryAliases: row.aliases } });
              p.openJob(job);
            }}>
              Job details
            </button>
          )}
        </div>}
      </div>
      {summary && <section className={card + ' space-y-2'} aria-label="Approved pricing">
        <h3 className="font-bold">Approved estimate · {formatMoney(estimate.total_cents)}</h3>
        <p className="text-sm text-slate-600">Approval applies to this estimate. Invoice edits leave it unchanged.</p>
        <p className="text-sm">Invoiced including drafts {formatMoney(summary.amountInvoicedCents)} · Paid {formatMoney(summary.amountPaidCents)}</p>
        <p className="text-sm">Remaining after payments {formatMoney(summary.remainingEstimateCents)}</p>
        {!!estimate.payment_schedule_items?.length && <p className="text-sm">Unbilled schedule {formatMoney(summary.remainingScheduledCents)}</p>}
        {whole && <button className={secondary} disabled={p.busy} onClick={() => {
          if (window.confirm('Create a draft invoice from the approved estimate? Nothing will be sent.')) void p.billEstimate(estimate);
        }}>Prepare invoice from approved estimate</button>}
      </section>}
      {estimates.length + invoices.length > 0 && (
        <div className={card}>
          <h3 className="font-bold">Documents</h3>
          {pdfError && <p role="alert">Couldn’t preview this document. Try again.</p>}
          {[...estimates, ...invoices].map((doc) => {
            const invoice = 'invoice_type' in doc;
            const kind = invoice
              ? doc.invoice_type === 'total'
                ? 'invoice'
                : doc.invoice_type + ' invoice'
              : 'estimate';
            return (
              <article className="mt-3 space-y-2 border-t pt-3" key={kind + doc.id}>
                <p className="break-words font-semibold">
                  {doc.title || kind} · {formatMoney(doc.total_cents)}
                </p>
                <p className="text-sm capitalize text-slate-600">
                  {doc.status.replace('_', ' ')} {invoice && doc.invoice_number}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button className={secondary} onClick={() => void preview(doc, setPdfError)}>
                    <FileText size={16} />
                    {kind === 'deposit invoice' ? 'View ' : 'Preview '}
                    {kind}
                  </button>
                  {doc.status === 'draft' && (invoice ? billing : capabilities.canLaunchEstimate) && (
                    <button
                      className={secondary}
                      onClick={() => {
                        navigate({ ...location, editor: {
                          title: row.title,
                          recoveryAliases: row.aliases,
                          invoiceId: invoice ? doc.id : undefined,
                          draftId: invoice && scope?.kind === 'draft' ? scope.id : undefined,
                        } });
                        if (invoice) p.editInvoice(doc);
                        else p.editEstimate(doc);
                      }}
                    >
                      Edit {kind}
                    </button>
                  )}
                </div>
                {invoice && approved && billingDifference(estimate, doc) && (
                  <p className="text-sm text-slate-700">{billingDifference(estimate, doc)}</p>
                )}
                {manager && !row.unavailable && <DocumentDelivery context={p} doc={doc} local={customer(doc).local} />}
              </article>
            );
          })}
        </div>
      )}
      {scope && (
        <DurableExpenseDrawer
          key={scope.kind + scope.id}
          client={client}
          scope={scope}
          recoveryAliases={row.aliases}
          recoveryKey={p.userId + ':' + contractor.id}
          initiallyOpen
        />
      )}
      {legacy && manager && (
        <p className={card}>
          Open this legacy draft and save it as private work before recording costs.
        </p>
      )}
    </section>
  );
}

type DocumentContext = Pick<Props, 'contractor' | 'connections' | 'locals' | 'logo'>;

type PropertyProps = Pick<Props, 'client' | 'locals' | 'connections'> & {
  contractorId: string;
  source: string | Inspection | Estimate | Invoice;
};

function OverviewProperty({ client, contractorId, source, locals, connections }: PropertyProps) {
  const [label, setLabel] = useState('');
  // A draft can become a document without changing the workspace key.
  // Clear the old display before paint, including on sharing changes.
  useLayoutEffect(() => {
    let live = true;
    setLabel('');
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
      const display = await readPlanningProperty(client, contractorId, subject);
      return [display.serviceLabel, display.serviceAddress.split('\n')[0]].filter(Boolean).join(' · ');
    }
    void load().catch(() => '').then(value => { if (live) setLabel(value); });
    return () => { live = false; };
  }, [client, contractorId, source, connections, locals]);
  const property = label;
  return property ? <p className="break-words text-sm text-slate-600" data-testid="job-overview-property">{property}</p> : null;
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
  context,
  children,
}: {
  doc: Estimate | Invoice;
  context: DocumentContext;
  children: React.ReactNode;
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
        Preview shows the last saved version. Private expenses stay with the saved work.
      </p>
      {error && <p role="alert">Couldn’t preview this document. Try again.</p>}
      {children}
    </aside>
  );
}


function DocumentDelivery({context: p, doc, local}: {context: Props; doc: Estimate | Invoice; local?: ContractorLocalContact}) {
  const invoice = 'invoice_type' in doc;
  const allowed = invoice ? p.billing : p.capabilities.canLaunchEstimate;
  if (!allowed || doc.contractor_id !== p.contractor.id || doc.status !== 'draft') return null;
  const capability = invoice ? p.invoiceSend : p.estimateSend;
  if (doc.homeowner_user_id) {
    const active = p.connections.some(c => c.homeowner_user_id === doc.homeowner_user_id && c.status === 'active');
    return active && <button type="button" className={primary}
      disabled={capability.disabled || p.sending}
      title={capability.disabled ? capability.reason : undefined}
      onClick={() => {
        if (!window.confirm(`Send this saved ${invoice ? 'invoice' : 'estimate'} to the connected customer for ${formatMoney(doc.total_cents)}?`)) return;
        if (invoice) void p.sendInvoice(doc);
        else void p.sendEstimate(doc);
      }}>{invoice ? 'Send invoice' : 'Send estimate'}</button>;
  }
  if (!local || !p.billing) return null;
  if (!doc.local_home_id || !local.homes?.some(h => h.id === doc.local_home_id && h.local_contact_id === local.id))
    return <p className="text-sm">Select an available property before sharing this document.</p>;
  const props = {client:p.client,localContact:local,canManage:true,disabledReason:capability.disabled ? capability.reason : ''};
  return invoice ? <LocalInvoiceDeliveryPanel {...props} invoice={doc} onInvoiceChanged={p.reload} />
    : <LocalEstimateDeliveryPanel {...props} estimate={doc} onEstimateChanged={p.reload} />;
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
        : <p>Link this invoice to saved work before adding expenses.</p>}
  </SavedDocumentTools>;
}
