import type { PricingValidation } from './usePricingValidation';
import { useEffect, useRef, useState } from 'react';
import type { DraftIntendedOutput, SharedDraftComposerDraft } from '../drafts/draftComposerTypes';
import type { InvoiceServiceAddress } from '../invoices/invoicePdfAddress';
import type { DocumentTools } from './PricingFields';
import { customerEstimate, customerInvoice, type DocumentKind } from './pricingModel';
import { PricingSheet } from './PricingSheet';

export type PricingActionsProps = {
  pendingJob?: boolean;
  estimate: boolean;
  invoice: boolean;
  job: boolean;
  tools: DocumentTools;
  prepare: (type: DraftIntendedOutput, saveOnly?: boolean) => void;
  service: () => Promise<InvoiceServiceAddress>;
};

export function PricingActions({ actions, draft, business, logo, customer, saveChoice, closeSave, validation }: {
  actions: PricingActionsProps;
  draft: SharedDraftComposerDraft;
  business?: string;
  logo?: string;
  customer?: string;
  validation: PricingValidation;
  saveChoice: boolean;
  closeSave: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    setError('');
    setBusy(false);
    return () => { request.current += 1; };
  }, [draft, customer, business, actions.estimate, actions.invoice]);

  async function choose(kind: DocumentKind, preview: boolean, saveOnly = false) {
    if (busy || !actions[kind]) return;
    if (!validation.validate(kind) || !customer) {
      closeSave();
      return;
    }
    setError('');
    if (!preview) {
      closeSave();
      actions.prepare(kind, saveOnly);
      return;
    }
    const token = ++request.current;
    setBusy(true);
    try {
      const [pdf, service] = await Promise.all([import('../../utils/pdfDocuments'), actions.service()]);
      const context = { contractorName: business || 'Contractor', contractorLogoUrl: logo, customerName: customer };
      const result = kind === 'estimate'
        ? await pdf.createEstimatePdf(customerEstimate(draft), {
          ...context, documentLabel: 'Estimate', customerAddress: service.serviceAddress || service.serviceLabel, previewGeneratedAt: new Date(),
        })
        : await pdf.createInvoicePdf(customerInvoice(draft), { ...context, ...service, planningPreview: true });
      if (request.current === token) pdf.previewPdfBlob(result.blob, result.fileName);
    } catch {
      if (request.current === token) setError('Could not load the preview. Check the property and try again. Your edits are here.');
    } finally {
      if (request.current === token) setBusy(false);
    }
  }

  const kinds = (['estimate', 'invoice'] as const).filter(kind => actions[kind]);
  const problem = error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>;

  return <section aria-label="Customer documents" className="space-y-3 pt-3">
    <h3 className="font-bold text-slate-950">Customer documents</h3>
    {!saveChoice && (validation.summary || problem)}
    {!actions.pendingJob && !draft.line_items.length && !validation.problem &&
      <p className="text-sm text-slate-700">Enter a description and price on Line 1 to preview or send. Use 0 for included work.</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      {kinds.map(kind => <div key={kind} role="group" aria-label={kind==='estimate'?'Estimate actions':'Invoice actions'} className="grid min-w-0 grid-cols-2 items-center gap-2">
        <button type="button" disabled={busy} className="min-h-11 rounded-xl border border-blue-200 bg-white text-sm font-semibold text-blue-700" onClick={() => void choose(kind, true)}>Preview {kind}</button>
        <button type="button" disabled={busy || actions.pendingJob} className="min-h-11 rounded-xl bg-blue-600 disabled:opacity-50 px-2 text-sm font-semibold text-white" onClick={() => void choose(kind, false)}>Send as {kind}</button>
      </div>)}
    </div>
    {saveChoice && <PricingSheet title="Save document" close={closeSave}>
      <div className="space-y-3 text-sm">
        <p>To keep these payment or document settings, save an unsent document in this job. Nothing will be sent.</p>
        {problem}
        {kinds.map(kind => <button type="button" key={kind} className="min-h-11 w-full rounded-xl bg-blue-600 font-semibold text-white"
          onClick={() => void choose(kind, false, true)}>Save unsent {kind}</button>)}
        <button type="button" className="min-h-11 font-semibold" onClick={closeSave}>Cancel</button>
      </div>
    </PricingSheet>}
  </section>;
}
