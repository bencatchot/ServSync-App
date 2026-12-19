import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { BookOpen, ChevronDown, Clock3, LayoutTemplate, Pencil, Plus } from 'lucide-react';
import { PricingSheet } from './PricingSheet';
import type { Estimate, Invoice } from '../../types';
import { formatMoney } from '../../utils/format';
import type { savedJobContent } from './savedJobContent';
import './jobDocument.css';

export const documentBar = 'job-bar flex items-center justify-between gap-2 py-2 text-sm';
export const outline =
  'inline-flex items-center justify-center gap-1.5 rounded-[10px] min-h-11 border border-[#b7cce7] bg-white px-3 text-sm font-semibold text-[#223d67] disabled:opacity-60 hover:bg-blue-50';

// Keep private controls outside the customer document in every phase.
export function JobDocument({
  enabled = true,
  children,
  documents,
  actions,
}: {
  enabled?: boolean;
  children: ReactNode;
  documents?: ReactNode;
  actions?: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <>
      <div data-testid="job-sheet" className="job-sheet">
        {children}
        <section aria-label="Customer documents" className="job-documents">
          {documents}
        </section>
      </div>
      <section aria-label="Job actions" className="job-operations">
        <h3>Job actions</h3>
        {actions}
      </section>
    </>
  );
}

export function JobDocumentBanner({
  business,
  logo,
  title,
  stage,
  edit,
}: {
  business?: string;
  logo?: string | null;
  title: string;
  stage: string;
  edit?: () => void;
}) {
  return (
    <div data-testid="job-document-banner" className="job-mast">
      {logo && <img src={logo} alt="" className="size-11 rounded bg-white object-contain" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{business || 'Contractor'}</p>
        <h2
          id="job-overview-title"
          tabIndex={-1}
          className="mt-0.5 text-xl font-bold leading-tight tracking-tight outline-none sm:text-2xl"
        >
          {title || 'New job'}
        </h2>
        <span className="sr-only">{stage}</span>
      </div>
      {edit && (
        <button
          type="button"
          aria-label="Edit job title"
          className="grid size-11 shrink-0 place-items-center rounded-lg sm:border sm:border-white/40 sm:bg-white/10"
          onClick={edit}
        >
          <Pencil size={17} />
        </button>
      )}
    </div>
  );
}

export function JobContact({
  customer,
  property,
  edit,
}: {
  customer: string;
  property: ReactNode;
  edit?: () => void;
}) {
  return (
    <div className="job-contact" data-testid="job-contact">
      <div>
        <p className="job-label">Customer</p>
        <strong>{customer || 'Unavailable'}</strong>
      </div>
      <div>
        <p className="job-label">Service property</p>
        {property}
      </div>
      {edit && (
        <button type="button" className="job-link" onClick={edit}>
          <Pencil size={14} />
          Edit
        </button>
      )}
    </div>
  );
}

export function LineHeading({ book, template }: { book?: () => void; template?: () => void }) {
  return (
    <>
      <div className="job-heading" role="group" aria-label="Line item tools">
        <h3>Line items</h3>
        {(book || !template) && (
          <button type="button" className="job-link" disabled={!book} onClick={book}>
            <BookOpen size={15} />
            Price Book
          </button>
        )}
        <button type="button" className="job-link" disabled={!template} onClick={template}>
          <LayoutTemplate size={15} />
          Use template
        </button>
      </div>
      <div aria-hidden="true" className="job-columns job-label">
        <span>Description</span>
        <span>Qty</span>
        <span className="job-unit">Unit</span>
        <span>Unit price</span>
        <span>Amount</span>
      </div>
    </>
  );
}

export function SavedJobLines({
  content,
  pricing,
}: {
  content: ReturnType<typeof savedJobContent>;
  pricing?: Estimate | Invoice;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <LineHeading />
      {content?.lines.length ? (
        content.lines.map((line) => (
          <details key={line.id} className="job-saved-row">
            <summary className="job-columns">
              <span>{line.title}</span>
              <span>{line.quantity}</span>
              <span className="job-unit">{line.unit}</span>
              <span>{line.price == null ? '—' : formatMoney(line.price)}</span>
              <strong>{line.price == null ? '—' : formatMoney(Math.round(line.quantity * line.price))}</strong>
              <ChevronDown size={15} className="mx-auto" />
            </summary>
            <p className="p-3 text-sm">
              {line.nonBillable ? (
                'Non-billable'
              ) : line.price == null ? (
                'Price to be confirmed'
              ) : (
                <>
                  {line.quantity} {line.unit} × {formatMoney(line.price)}
                </>
              )}
            </p>
          </details>
        ))
      ) : (
        <p className="py-3 text-sm text-slate-600">No line items to display.</p>
      )}
      <div className="job-after-lines">
        <button type="button" className="job-link" disabled>
          <Plus size={15} />
          Add line
        </button>
        <button type="button" className="job-link" disabled={!pricing} onClick={() => setOpen(true)}>
          <Clock3 size={15} />
          Labor pricing
          <ChevronDown size={14} />
        </button>
        {open && pricing && (
          <PricingSheet title="Labor pricing" close={() => setOpen(false)}>
            <div className="space-y-3 text-sm">
              <p className="font-semibold">{'invoice_type' in pricing ? 'Invoice' : 'Estimate'} · Saved pricing</p>
              {pricing.labor_mode === 'job_total' && <p>Whole job · {pricing.job_labor_hours ?? '—'} hr</p>}
              {pricing.labor_mode === 'line_specific' && <p>Hours by line item</p>}
              <p>
                Customer rate ·{' '}
                {pricing.labor_rate_cents == null ? '—' : formatMoney(pricing.labor_rate_cents) + '/hr'}
              </p>
              <p>
                Labor including priced lines ·{' '}
                {pricing.labor_total_cents == null ? '—' : formatMoney(pricing.labor_total_cents)}
              </p>
            </div>
          </PricingSheet>
        )}
      </div>
    </>
  );
}

// The established editors keep their own validation, confirmation and save
// behavior. Keep the selected record mounted under them, including on mobile.
export function JobSurface({
  pane,
  editing,
  children,
}: {
  pane: ReactNode;
  editing: boolean;
  children: ReactNode;
}) {
  const background = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = background.current;
    if (!editing || !node) return;
    node.inert = true;
    panel.current?.focus({ preventScroll: true });
    return () => {
      node.inert = false;
    };
  }, [editing]);
  return (
    <div className="space-y-5">
      {pane && <div ref={background}>{pane}</div>}
      {editing ? (
        <div className="fixed inset-0 z-40 !m-0 bg-slate-950/40">
          <div
            ref={panel}
            tabIndex={-1}
            role="region"
            aria-label="Edit saved work"
            className="absolute inset-x-0 bottom-0 max-h-[91dvh] space-y-4 overflow-auto overscroll-contain rounded-t-2xl bg-slate-50 p-3 pb-20 outline-none sm:inset-y-0 sm:left-auto sm:max-h-screen sm:w-[min(92vw,52rem)] sm:rounded-none sm:p-5"
          >
            {children}
          </div>
        </div>
      ) : (
        children
      )}
    </div>
  );
}
