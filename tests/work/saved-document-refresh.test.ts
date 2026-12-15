import assert from 'node:assert/strict';
import test from 'node:test';
import type { Estimate, Invoice } from '../../src/types';
import { canAdoptSavedWorkDocument, replaceSavedWorkDocument } from '../../src/features/work/savedDocumentRefresh';

const identity = { id: 'edited', contractorId: 'company', replay: false };
const base = { id: identity.id, contractor_id: 'company', status: 'draft', line_items: [],
  updated_at: '2026-12-14T18:00:00Z' } as const;
const estimate = { ...base, payment_schedule_items: [], title: 'New estimate details' } as Estimate;
const invoice = { ...base, invoice_type: 'deposit', backlog_items: [], title: 'New invoice details' } as Invoice;

test('Work uses the complete new estimate or invoice response, not an earlier replay or a partial result', () => {
  assert.equal(canAdoptSavedWorkDocument('estimate', estimate, identity), true);
  assert.equal(canAdoptSavedWorkDocument('invoice', invoice, identity), true);
  assert.equal(canAdoptSavedWorkDocument('invoice', estimate, identity), false);
  assert.equal(canAdoptSavedWorkDocument('estimate', { ...estimate, payment_schedule_items: undefined }, identity), false);
  assert.equal(canAdoptSavedWorkDocument('invoice', { ...invoice, backlog_items: undefined }, identity), false);
  assert.equal(canAdoptSavedWorkDocument('invoice', invoice, { ...identity, id: 'other' }), false);
  assert.equal(canAdoptSavedWorkDocument('invoice', invoice, { ...identity, contractorId: 'other' }), false);
  assert.equal(canAdoptSavedWorkDocument('invoice', invoice, { ...identity, replay: true }), false);
  assert.equal(canAdoptSavedWorkDocument('invoice', invoice, { ...identity, replay: undefined }), false);
});

test('Work updates one record without replacing other documents or reverting a newer status', () => {
  const unrelated = { ...invoice, id: 'unrelated', status: 'paid' } as Invoice;
  const old = { ...invoice, updated_at: '2026-12-14T17:00:00Z' };
  assert.deepEqual(replaceSavedWorkDocument([unrelated, old], invoice), [invoice, unrelated]);
  const newer = [{ ...invoice, updated_at: '2026-12-14T19:00:00Z' }];
  assert.strictEqual(replaceSavedWorkDocument(newer, invoice), newer);
  const issued = [{ ...invoice, status: 'sent' } as Invoice];
  assert.strictEqual(replaceSavedWorkDocument(issued, invoice), issued);
});
