import { useEffect, useRef, useState } from 'react';
import type { Invoice } from '../../types';
import type { DraftIntendedOutput, SharedDraftComposerDraft } from '../drafts/draftComposerTypes';
import { draftEstimatePreview, estimatePreviewError } from '../onboarding/estimatePreview';
import type { InvoiceServiceAddress } from '../invoices/invoicePdfAddress';

export type PricingActionsProps = {
  estimate: boolean;
  invoice: boolean;
  job: boolean;
  prepare: (type: DraftIntendedOutput) => void;
  service: () => Promise<InvoiceServiceAddress>;
};

// The PDF model is presentation only. Its fields come from the customer-safe
// estimate projection, never from a persisted invoice or the expense ledger.
function pricingInvoicePreview(draft: SharedDraftComposerDraft): Invoice {
  const { line_items, ...record } = draftEstimatePreview(draft);
  return {
    ...record, tax_cents: 0, tax_rate_percent: 0, status: 'draft', invoice_type: 'total', invoice_number: 'Preview only',
    job_id: null, estimate_id: null, amount_paid_cents: 0, discount_cents: 0,
    issued_at: null, due_at: null, paid_at: null, voided_at: null,
    line_items: line_items?.map(line => ({
      id: line.id, invoice_id: 'preview-only', line_type: line.line_type,
      description: line.description, line_title: line.line_title,
      customer_description: line.customer_description, quantity: line.quantity, unit: line.unit,
      labor_hours: line.labor_hours, unit_price_cents: line.unit_price_cents,
      sort_order: line.sort_order, created_at: '', updated_at: '',
    })),
  };
}

export function PricingActions({ actions, draft, business, logo, customer }: {
  actions: PricingActionsProps;
  draft: SharedDraftComposerDraft;
  business?: string;
  logo?: string;
  customer?: string;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    setError('');
    setBusy(false);
    const invalidate = () => { request.current += 1; };
    return invalidate;
  }, [draft, customer, business, actions.estimate, actions.invoice]);

  async function choose(kind: 'invoice' | 'estimate', preview: boolean) {
    if (busy || !actions[kind]) return;
    const problem = estimatePreviewError(draft, kind);
    if (!customer || problem) {
      setError(!customer ? 'Select an available customer in Edit details.' : problem.replace(/draft title/i, 'job title'));
      return;
    }
    setError('');
    if (!preview) { actions.prepare(kind); return; }
    const token = ++request.current;
    setBusy(true);
    try {
      const [pdf, service] = await Promise.all([import('../../utils/pdfDocuments'), actions.service()]);
      const context = { contractorName: business || 'Contractor', contractorLogoUrl: logo, customerName: customer };
      const result = kind === 'estimate'
        ? await pdf.createEstimatePdf(draftEstimatePreview(draft), {
          ...context, documentLabel: 'Estimate', customerAddress: service.serviceAddress || service.serviceLabel, previewGeneratedAt: new Date(),
        })
        : await pdf.createInvoicePdf(pricingInvoicePreview(draft), { ...context, ...service, planningPreview: true });
      if (request.current === token) pdf.previewPdfBlob(result.blob, result.fileName);
    } catch {
      if (request.current === token) setError('Could not load the preview. Check the property and try again. Your edits are here.');
    } finally {
      if (request.current === token) setBusy(false);
    }
  }

  return <section aria-label="Customer documents" className="space-y-3 border-t border-slate-200 pt-4">
    <h3 className="font-bold text-slate-950">Customer documents</h3>
    <p className="text-sm text-slate-600">Preview either format. Preparing one creates an unsent draft for review. You can adjust tax and terms there before sending.</p>
    {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      {(['estimate', 'invoice'] as const).map(kind => actions[kind] && (
        <div key={kind} className="grid gap-2 rounded-xl border border-slate-200 p-3">
          <button type="button" disabled={busy} className="min-h-11 rounded-xl bg-blue-50 text-sm font-semibold text-blue-700" onClick={() => void choose(kind, true)}>Preview {kind}</button>
          <button type="button" disabled={busy} className="min-h-11 rounded-xl border border-blue-200 text-sm font-semibold text-blue-700" onClick={() => void choose(kind, false)}>Prepare {kind}</button>
        </div>
      ))}
    </div>
    {actions.job && <button type="button" disabled={busy} className="min-h-11 text-sm font-semibold text-slate-700" onClick={() => actions.prepare('job')}>Start field work</button>}
  </section>;
}
