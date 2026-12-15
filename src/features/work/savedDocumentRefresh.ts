import type { Estimate, Invoice } from '../../types';

type SavedDocument = Estimate | Invoice;

// The normal write returns the full record. A replay can contain a historical
// snapshot, so the existing refresh path remains authoritative for replays.
export function canAdoptSavedWorkDocument(
  kind: 'estimate' | 'invoice',
  saved: SavedDocument,
  identity: { id: string | null; contractorId: string; replay: unknown },
) {
  return Boolean(identity.id && saved.id === identity.id &&
    saved.contractor_id === identity.contractorId && saved.status === 'draft' &&
    identity.replay === false && Array.isArray(saved.line_items) &&
    ('invoice_type' in saved
      ? kind === 'invoice' && Array.isArray(saved.backlog_items)
      : kind === 'estimate' && Array.isArray(saved.payment_schedule_items)));
}

export function replaceSavedWorkDocument<T extends SavedDocument>(rows: T[], saved: T) {
  const prior = rows.find(row => row.id === saved.id);
  if (prior && (prior.contractor_id !== saved.contractor_id || prior.status !== 'draft' ||
      Date.parse(prior.updated_at) > Date.parse(saved.updated_at))) return rows;
  return [saved, ...rows.filter(row => row.id !== saved.id)];
}
