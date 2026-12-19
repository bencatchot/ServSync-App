import type { PricingValidation } from './usePricingValidation';
import { useEffect, useRef, useState } from 'react';
import type { DraftIntendedOutput, SharedDraftComposerDraft } from '../drafts/draftComposerTypes';
import type { InvoiceServiceAddress } from '../invoices/invoicePdfAddress';
import type { DocumentTools } from './PricingFields';
import { customerEstimate, customerInvoice, type DocumentKind } from './pricingModel';
import { ChevronDown, Eye, Send } from 'lucide-react';
import { outline } from './JobDocument';
import { PricingSheet } from './PricingSheet';

export type PricingActionsProps = {
  pendingJob?: boolean;
  progress?: boolean;
  closed?: boolean;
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
  const [menu,setMenu] = useState<'Preview'|'Send as'>();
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

  return <>
    <div className="job-doc-heading">
      <div><h3>Customer documents</h3><p className="text-xs text-slate-600">Nothing sent</p></div>
      {kinds.length > 0 && <>
        <button type="button" aria-haspopup="dialog" disabled={busy} className={outline} onClick={()=>setMenu('Preview')}>
          <Eye size={16}/>Preview<ChevronDown size={14}/>
        </button>
        <button type="button" aria-haspopup="dialog" disabled={busy || actions.pendingJob || actions.closed}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#005fd6] px-3 font-semibold text-white disabled:opacity-50"
          onClick={()=>setMenu('Send as')}><Send size={15}/>Send as<ChevronDown size={14}/></button>
      </>}
    </div>
    {!saveChoice && (validation.summary || problem)}
    {menu && <PricingSheet title={menu} close={()=>setMenu(undefined)}>
      <p className="mb-4 text-sm text-slate-600">{menu==='Preview' ? 'Review the PDF without sending.' : 'Review the document and recipient before sending.'}</p>
      {kinds.map(kind=><button type="button" key={kind} disabled={busy || (menu==='Send as' && (actions.pendingJob || actions.closed))}
        className={outline+' mb-2 w-full'} onClick={()=>{setMenu(undefined);void choose(kind, menu==='Preview');}}>{menu} {kind}</button>)}
    </PricingSheet>}
    {saveChoice && <PricingSheet title="Save document" close={closeSave}>
      <div className="space-y-3 text-sm">
        <p>To keep these payment or document settings, save an unsent document in this job. Nothing will be sent.</p>
        {problem}
        {kinds.map(kind => <button type="button" key={kind} className="min-h-11 w-full rounded-xl bg-blue-600 font-semibold text-white"
          onClick={() => void choose(kind, false, true)}>Save unsent {kind}</button>)}
        <button type="button" className="min-h-11 font-semibold" onClick={closeSave}>Cancel</button>
      </div>
    </PricingSheet>}
  </>;
}
