import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { formatMoney } from '../../utils/format';
import type { WorkComposerLineDraft } from '../work-composer/types';
import { WORK_COMPOSER_LINE_TYPE_LABELS, workComposerLineIsUnpriced, workComposerLineTotalCents } from '../work-composer/workComposerDrafts';
import type { PricingActionsProps } from './PricingActions';

// Mounted with a key covering the selected subject. Never reuse another
// property's address, even while a new authorization check is in flight.
export function PricingAddress({ read }: { read: PricingActionsProps['service'] }) {
  const [lookup] = useState(() => read);
  const [address, setAddress] = useState('');
  useEffect(() => {
    let live = true;
    void lookup().then(result => {
      if (live) setAddress(result.serviceAddress || result.serviceLabel || '');
    }).catch(() => { /* Hide unconfirmed details. */ });
    return () => { live = false; };
  }, [lookup]);
  return address ? <p className="text-sm text-slate-600">{address}</p> : null;
}

export function PricingLine({ line, edit }: { line: WorkComposerLineDraft; edit: () => void }) {
  const title = line.line_title || line.description || 'Untitled line';
  const unpriced = workComposerLineIsUnpriced(line);
  const rate = Number(line.unit_price.replace(/[$,]/g, '').trim());
  return <button type="button" aria-label={'Edit ' + title} onClick={edit}
    className="flex min-h-12 w-full items-start gap-2 rounded-lg bg-slate-50 p-3 text-left text-sm text-slate-950 hover:bg-blue-50">
    <span className="min-w-0 flex-1 break-words">
      <span className="block font-semibold">{title}</span>
      <span className="block text-xs leading-5 text-slate-600">{WORK_COMPOSER_LINE_TYPE_LABELS[line.line_type]} · {line.quantity} {line.unit}
        {!unpriced && Number.isFinite(rate) && ' @ ' + formatMoney(Math.round(rate * 100))}</span>
      {line.customer_description && <span className="block whitespace-pre-wrap text-xs text-slate-600">{line.customer_description}</span>}
    </span>
    <span className="font-semibold tabular-nums">{unpriced ? 'Price pending' : formatMoney(workComposerLineTotalCents(line))}</span>
    <Pencil aria-hidden size={14} className="mt-0.5 shrink-0 text-blue-700"/>
  </button>;
}
