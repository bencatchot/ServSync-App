import { formatMoney } from '../../utils/format';
import type { savedJobContent } from './savedJobContent';

// Shared by the editable plan and its saved, read-only counterpart.
export const documentCanvas = 'pricing-canvas min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-6';
export const documentBar = 'sticky top-[4.25rem] z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm sm:top-2';
export const lineSection = 'rounded-xl border border-blue-200 bg-blue-50 p-3 sm:p-4';
export const lineTools = 'mt-2 grid grid-cols-2 gap-2 max-[350px]:[&>button]:text-xs sm:flex sm:flex-wrap sm:items-center';

export function JobDocumentBanner({ business, logo, stage }: { business?:string; logo?:string|null; stage:string }) {
  return <div data-testid="job-document-banner" className="-mx-3 -mt-3 flex items-center justify-between gap-3 rounded-t-xl bg-[#0078FF] px-4 py-5 text-white sm:-mx-6 sm:-mt-6 sm:px-6">
    {logo && <img src={logo} alt="" className="size-11 rounded bg-white object-contain" />}
    <p className="min-w-0 flex-1 break-words text-lg font-semibold">{business || 'Contractor'}</p>
    <span className="max-w-[55%] rounded-full bg-white/20 px-2 py-1 text-xs font-semibold">{stage}</span>
  </div>;
}

export function SavedJobLines({ content }: { content: ReturnType<typeof savedJobContent> }) {
  if (!content?.lines.length) return null;
  return <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-blue-100 bg-white px-3">
    {content.lines.map(line => <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
      <span className="min-w-0 flex-1 basis-36 break-words font-semibold text-slate-950">{line.title}</span>
      <span className="break-words tabular-nums text-slate-700">{line.nonBillable ? 'Non-billable' :
        line.price == null ? 'Price to be confirmed' : <>{line.quantity} {line.unit} × {formatMoney(line.price)}</>}</span>
    </li>)}
  </ul>;
}
