import assert from 'node:assert/strict';
import test from 'node:test';
import { overviewPropertySource, savedPropertySubject, readPlanningProperty } from '../../src/features/work/planningProperty';
import type { DurableDraftSupabaseClient } from '../../src/features/drafts/durableDraftLaunchApi';
import { submissionRecovery } from '../../src/features/expenses/submissionRecovery';
import type { Estimate, Inspection, Invoice, JobWorkItem } from '../../src/types';
import type { DurableDraftListPresentation } from '../../src/features/drafts/durableDraftMappings';
import { estimateBillingSummary } from '../../src/features/estimates/depositWorkflow';
import { billingDifference, canBillApprovedScope, expenseAnchor, nextScheduleRow, workRecords, workStep } from '../../src/features/work/workRecords';

const base = { contractor_id: 'office', local_home_id: 'same-property', title: 'Valve' };
const job = { ...base, id: 'j', estimate_id: 'e', job_status: 'completed', name: 'Valve' } as Inspection;
const estimate = {
  ...base,
  id: 'e',
  inspection_id: 'j',
  status: 'accepted',
  subtotal_cents: 100000,
  total_cents: 100000,
  payment_schedule_items: [
    {
      id: 'd',
      estimate_id: 'e',
      invoice_type: 'deposit',
      linked_invoice_id: 'paid',
      calculated_amount_cents: 20000,
      sort_order: 0,
    },
    {
      id: 'f',
      estimate_id: 'e',
      invoice_type: 'final',
      linked_invoice_id: null,
      calculated_amount_cents: 80000,
      sort_order: 1,
    },
  ],
} as Estimate;
const paid = {
  ...base,
  id: 'paid',
  estimate_id: 'e',
  invoice_type: 'deposit',
  status: 'paid',
  total_cents: 20000,
  amount_paid_cents: 20000,
} as Invoice;
const draft = {
  contractorId: 'office',
  draftId: 'source',
  title: 'Valve',
  status: 'active',
} as DurableDraftListPresentation;

test('one saved identity survives launch and reciprocal conversion, independent of other work at the property', async () => {
  const [initial] = workRecords('office', [draft], [], [], []);
  assert.deepEqual(expenseAnchor(initial), { kind: 'draft', id: 'source' });
  const consumed = {
    ...draft,
    status: 'consumed' as const,
    outputAvailable: true,
    launchedOutputType: 'estimate' as const,
    liveOutputId: 'e',
    outputIdSnapshot: 'e',
  };
  const rows = workRecords(
    'office',
    [consumed, { ...draft, draftId: 'other' }],
    [job],
    [estimate],
    [paid, paid],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].key, initial.key);
  assert.equal(rows[0].invoices.length, 1);
  assert.deepEqual(expenseAnchor(rows[0]), { kind: 'job', id: 'j' });
  assert.equal(rows[1].draft?.draftId, 'other');
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  };
  const plan = await submissionRecovery('actor:office', storage, expenseAnchor(initial)!);
  plan.start('unconfirmed');
  const converted = await submissionRecovery('actor:office', storage, expenseAnchor(rows[0])!, rows[0].aliases);
  assert.equal(converted.read(), 'unconfirmed');
  const other = await submissionRecovery('actor:office', storage, expenseAnchor(rows[1])!, rows[0].aliases);
  assert.equal(other.read(), null);
  const [mismatch] = workRecords('office', [{ ...consumed, outputIdSnapshot: 'different' }], [job], [estimate], []);
  assert.equal((await submissionRecovery('actor:office', storage, expenseAnchor(mismatch)!, mismatch.aliases)).read(), null);
  converted.clear('unconfirmed');
  assert.equal(plan.read(), null);
  assert.equal(workStep(rows[0], [], true).label, 'Review final invoice · $800.00');
  assert.equal(workStep(rows[0], [], false).action, 'review');
});

test('schedule labels come from verified rows, never balances or a first matching invoice', () => {
  const rows = estimate.payment_schedule_items!;
  const progress = {
    ...estimate,
    payment_schedule_items: [rows[0], { ...rows[1], invoice_type: 'progress' as const }],
  };
  assert.equal(nextScheduleRow(progress, [paid])?.invoice_type, 'progress');
  for (const invalid of [
    [],
    [{ ...paid, contractor_id: 'elsewhere' }],
    [{ ...paid, estimate_id: 'elsewhere' }],
    [{ ...paid, total_cents: 100 }],
    [paid, { ...paid, id: 'unknown' }],
  ]) {
    assert.equal(nextScheduleRow(estimate, invalid), undefined);
  }
  assert.equal(nextScheduleRow({ ...estimate, payment_schedule_items: [] }, [paid]), undefined);
  assert.equal(nextScheduleRow({ ...estimate, total_cents: 99999 }, [paid]), undefined);
  const final = {
    ...paid,
    id: 'bill',
    job_id: 'j',
    invoice_type: 'final' as const,
    status: 'draft' as const,
    total_cents: 80000,
    amount_paid_cents: 0,
  };
  const billed = { ...estimate, payment_schedule_items: [rows[0], { ...rows[1], linked_invoice_id: 'bill' }] };
  const [row] = workRecords('office', [], [job], [billed], [paid, final]);
  assert.equal(row.invoices.length, 2);
  assert.equal(workStep(row, [], true).action, 'invoice');
  assert.equal(workStep(row, [], true).stage, 'Completed');
  assert.equal(workStep(row, [], true).attention, true);
});

test('unlinked, conflicting, missing and cross-contractor records cannot borrow a ledger', () => {
  const standalone = { ...paid, estimate_id: null };
  const conflict = { ...paid, id: 'conflict', job_id: 'missing' };
  const missing = { ...draft, status: 'consumed' as const, liveOutputId: null, outputIdSnapshot: 'e' };
  const rows = workRecords(
    'office',
    [missing],
    [job],
    [estimate],
    [standalone, conflict, { ...paid, contractor_id: 'other' }],
  );
  assert.equal(rows.length, 4);
  assert.equal(rows[0].invoices.length, 0);
  assert.equal(rows[1].unlinked, true);
  for (const row of rows.slice(1)) assert.equal(expenseAnchor(row), null);
  assert.ok(rows[2].unavailable && rows[3].unavailable);
});

test('a direct job needs no estimate and a deposit never hides eligible work items', () => {
  const direct = { ...job, estimate_id: null };
  const [row] = workRecords('office', [], [direct], [], [{ ...paid, job_id: job.id, estimate_id: null }]);
  const item = {
    completion_status: 'completed',
    billable: true,
    billing_status: 'unbilled',
    unit_price_cents: 80000,
  } as JobWorkItem;
  assert.deepEqual(expenseAnchor(row), { kind: 'job', id: 'j' });
  assert.equal(workStep(row, [item], true).label, 'Review unbilled items');
  assert.equal(workStep(row, [{ ...item, reserved_invoice_id: 'other' }], true).attention, false);
});

test('a standalone invoice only inherits the exact planning source from a matching launch', () => {
  const standalone = { ...paid, estimate_id: null, status: 'draft' as const };
  const launch = {
    ...draft,
    status: 'consumed' as const,
    outputAvailable: true,
    launchedOutputType: 'invoice' as const,
    liveOutputId: standalone.id,
    outputIdSnapshot: standalone.id,
  };
  const rows = workRecords('office', [launch, { ...draft, draftId: 'other' }], [], [], [
    standalone, { ...standalone, id: 'unrelated' },
  ]);
  assert.deepEqual(expenseAnchor(rows[0]), { kind: 'draft', id: 'source' });
  assert.equal(expenseAnchor(rows[1]), null);
  assert.deepEqual(expenseAnchor(rows[2]), { kind: 'draft', id: 'other' });
  const mismatch = workRecords('office', [{ ...launch, outputIdSnapshot: 'different' }], [], [], [standalone]);
  assert.equal(expenseAnchor(mismatch[0]), null);
});

test('schedule amounts, invoices and collected payments stay distinct', () => {
  const [row] = workRecords('office', [], [job], [estimate], [paid]);
  assert.equal(canBillApprovedScope(row, [paid], []), false);
  assert.match(billingDifference(estimate, paid), /Scheduled portion/);
  assert.match(billingDifference(estimate, { ...paid, total_cents: 20100 }), /differs/);
  assert.deepEqual(estimateBillingSummary(estimate, [paid]), {
    amountInvoicedCents: 20000, amountPaidCents: 20000, remainingEstimateCents: 80000, remainingScheduledCents: 80000,
  });
});

test('only the exact, unbilled accepted scope can seed an ordinary invoice', () => {
  const approved = { ...estimate, payment_schedule_items: [], scope: 'Valve', line_items: [
    { line_type: 'labor', description: 'Install', quantity: 1, unit_price_cents: 100000 },
  ] } as Estimate;
  const [row] = workRecords('office', [], [job], [approved], []);
  const before = JSON.stringify(approved);
  assert.equal(canBillApprovedScope(row, [], []), true);
  assert.equal(canBillApprovedScope(row, [paid], []), false);
  assert.equal(canBillApprovedScope(row, [], [{ reserved_invoice_id: 'another' } as JobWorkItem]), false);
  assert.equal(canBillApprovedScope({ ...row, unavailable: true }, [], []), false);
  assert.equal(canBillApprovedScope({ ...row, estimates: [{ ...approved, status: 'sent' }] }, [], []), false);
  assert.equal(billingDifference(approved, { ...paid, contractor_id: 'elsewhere' }), '');
  assert.equal(billingDifference(approved, { ...paid, estimate_id: 'other' }), '');
  assert.match(billingDifference(approved, { ...paid, scope: 'Different work' }), /scope, line items, total/);
  assert.equal(JSON.stringify(approved), before);
});

test('Overview follows the exact saved output and never borrows an address from a related invoice', () => {
  const consumed = {
    ...draft, status: 'consumed' as const, outputAvailable: true,
    launchedOutputType: 'estimate' as const, liveOutputId: 'e', outputIdSnapshot: 'e',
  };
  const standalone = { ...estimate, inspection_id: null, local_contact_id: 'person', local_home_id: 'rental' };
  const direct = { ...paid, estimate_id: null, local_contact_id: 'person', local_home_id: 'main' };
  assert.equal(overviewPropertySource(workRecords('office', [draft], [], [], [])[0]), draft.draftId);
  assert.equal(overviewPropertySource(workRecords('office', [consumed], [], [], [])[0]), null);
  assert.equal(overviewPropertySource(workRecords('office', [consumed], [], [standalone], [])[0]), standalone);
  assert.equal(overviewPropertySource(workRecords('office', [], [], [], [direct])[0]), direct);
  const [row] = workRecords('office', [consumed], [job], [estimate], [{ ...direct, estimate_id: 'e' }]);
  assert.equal(overviewPropertySource(row), job);
  assert.equal(savedPropertySubject(job, 'office'), null);
  assert.deepEqual(savedPropertySubject(standalone, 'office'), {
    type: 'local_contact', localContactId: 'person', localHomeId: 'rental',
  });
  assert.equal(savedPropertySubject(standalone, 'other'), null);
  assert.equal(savedPropertySubject({ ...standalone, home_id: 'ambiguous' }, 'office'), null);
});

test('converted connected work uses only the selected, currently shared property fields', async () => {
  const subject = savedPropertySubject({
    ...job, local_home_id: null, homeowner_user_id: 'person', home_id: 'rental',
  }, 'office');
  assert.ok(subject);
  const rental = { id: 'rental', nickname: 'Rental', address_line1: 'Private lane', share_address: false };
  const active = {
    homeowner_user_id: 'person', status: 'active', permissions: { share_home_overview: true, share_address: true },
    homes: [{ id: 'main', nickname: 'Main' }, rental],
  };
  const read = (data: unknown, error: unknown = null) => {
    const query = {
      eq() { return this; }, select() { return this; }, maybeSingle() { return { data, error }; },
    };
    return readPlanningProperty({ rpc: () => query } as unknown as DurableDraftSupabaseClient, 'office', subject);
  };
  const hidden = { serviceLabel: '', serviceAddress: '' };
  assert.deepEqual(await read(active), { ...hidden, serviceLabel: 'Rental' });
  assert.deepEqual(await read({ ...active, status: 'revoked' }), hidden);
  assert.deepEqual(await read({ ...active, homeowner_user_id: 'another' }), hidden);
  assert.deepEqual(await read({ ...active, homes: [active.homes[0]] }), hidden);
  assert.deepEqual(await read({ ...active, homes: [{ ...rental, share_home_overview: false }] }), hidden);
  assert.deepEqual(await read(active, { message: 'denied' }), hidden);
});
