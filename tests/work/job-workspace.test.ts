import assert from 'node:assert/strict';
import test from 'node:test';
import { savedJobContent } from '../../src/features/work/savedJobContent';
import { overviewPropertySource, savedPropertySubject, readPlanningProperty } from '../../src/features/work/planningProperty';
import type { DurableDraftSupabaseClient } from '../../src/features/drafts/durableDraftLaunchApi';
import type { Estimate, Inspection, Invoice, JobWorkItem } from '../../src/types';
import type { DurableDraftListPresentation } from '../../src/features/drafts/durableDraftMappings';
import { estimateBillingSummary } from '../../src/features/estimates/depositWorkflow';
import { billingDifference, canBillApprovedScope, canReviewItemBilling, workAnchor, nextScheduleRow, workRecords, workStep, matchesWorkFilter } from '../../src/features/work/workRecords';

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
  assert.deepEqual(workAnchor(initial), { kind: 'draft', id: 'source' });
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
  assert.deepEqual(workAnchor(rows[0]), { kind: 'job', id: 'j' });
  assert.equal(rows[1].draft?.draftId, 'other');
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
  for (const row of rows.slice(1)) assert.equal(workAnchor(row), null);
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
  assert.deepEqual(workAnchor(row), { kind: 'job', id: 'j' });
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
  assert.deepEqual(workAnchor(rows[0]), { kind: 'draft', id: 'source' });
  assert.equal(workAnchor(rows[1]), null);
  assert.deepEqual(workAnchor(rows[2]), { kind: 'draft', id: 'other' });
  const mismatch = workRecords('office', [{ ...launch, outputIdSnapshot: 'different' }], [], [], [standalone]);
  assert.equal(workAnchor(mismatch[0]), null);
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

test('Work filters preserve one linked job, open planning drafts and exact identities', () => {
  const active = {...job, job_status:'scheduled' as const};
  const recent = {...draft, updatedAt:'2026-12-14T01:00:00Z'};
  const other = {...draft, draftId:'foreign', contractorId:'elsewhere'};
  const rows = workRecords('office', [recent,other], [active], [estimate], [paid]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].draft?.draftId, recent.draftId);
  assert.ok(matchesWorkFilter(rows[0], false, 'drafts'));
  assert.ok(!matchesWorkFilter(rows[0], false, 'active'));
  assert.ok(matchesWorkFilter(rows[1], false, 'active'));
  assert.ok(matchesWorkFilter(rows[1], false, 'estimates'));
  assert.ok(!matchesWorkFilter(rows[1], false, 'drafts'));
  assert.ok(!matchesWorkFilter(rows[1], false, 'attention'));
  const [complete] = workRecords('office', [], [job], [estimate], [paid]);
  assert.ok(!matchesWorkFilter(complete, true, 'active'));
  assert.ok(matchesWorkFilter(complete, workStep(complete, [], true).attention, 'attention'));
  assert.ok(matchesWorkFilter({...complete, invoices:[{...paid,status:'draft'}]}, true, 'drafts'));
  assert.ok(matchesWorkFilter({...complete, estimates:[{...estimate,status:'draft'}]}, false, 'drafts'));
});

test('importing legacy work keeps the draft once without hiding a different same-title draft', () => {
  const legacy = {...job, id:'earlier', job_origin:'draft_composer', status:'draft', job_status:'draft'} as Inspection;
  const [before] = workRecords('office', [], [legacy], [], []);
  assert.ok(matchesWorkFilter(before, false, 'drafts'));
  assert.ok(!matchesWorkFilter(before, false, 'active'));
  const after = workRecords('office', [{...draft, legacyInspectionId:legacy.id}, {...draft,draftId:'other'}], [legacy], [], []);
  assert.deepEqual(after.map(row=>row.key), ['draft:source','draft:other']);
  assert.ok(after.every(row => !row.legacy));
  assert.ok(workStep(workRecords('office', [], [job], [], [])[0], [], true).attention);
});


test('the saved job shows only current field lines, with no private note or invoice substitution', () => {
  const [row] = workRecords('office', [], [job], [estimate], [paid]);
  const line = { id:'field', contractor_id:'office', inspection_id:'j', title:'Install', quantity:1,
    unit:'each', billable:true, completion_status:'open', unit_price_cents:0, internal_notes:'private' } as JobWorkItem;
  const view = savedJobContent(row, [line, {...line,id:'blank',unit_price_cents:null},
    {...line,id:'excluded',billable:false,unit_price_cents:15000},
    {...line,contractor_id:'different'}, {...line,inspection_id:'elsewhere'},
    {...line,completion_status:'removed'}, {...line,completion_status:'declined'}]);
  assert.deepEqual(view?.lines.map(l => [l.id,l.price,l.nonBillable]),[
    ['field',0,false], ['blank',null,false], ['excluded',null,true],
  ]);
  assert.ok(!JSON.stringify(view).includes('private'));
  assert.equal(savedJobContent({...row,unavailable:true},[line]),null);
});

test('without a field job, show the single quote in order and never combine it with payment documents', () => {
  const quote = {...estimate, inspection_id:null, scope:'Install', line_items:[
    {id:'b',sort_order:2,description:'Second'}, {id:'a',sort_order:1,line_title:'First'},
  ]} as Estimate;
  const [row] = workRecords('office',[],[],[quote],[paid]);
  assert.deepEqual(savedJobContent(row,[])?.lines.map(i=>i.title),['First','Second']);
  assert.equal(savedJobContent({...row,estimates:[],invoices:[paid,{...paid,id:'other'}]},[]),null);
});

test('item review excludes overlap with schedule, prior bills and missing links', () => {
  const field = {...job, estimate_id:null};
  const row = workRecords('office',[],[field],[],[])[0];
  const ready = {id:'r',contractor_id:'office',inspection_id:'j',billable:true,completion_status:'completed',
    billing_status:'unbilled',unit_price_cents:12000} as JobWorkItem;
  assert.equal(canReviewItemBilling(row,[ready],[]),true);
  assert.equal(canReviewItemBilling({...row,job,estimates:[estimate]},[ready],[]),false);
  assert.equal(canReviewItemBilling({...row,job},[ready],[]),false);
  assert.equal(canReviewItemBilling(row,[{...ready,contractor_id:'other'}],[]),false);
  assert.equal(canReviewItemBilling(row,[{...ready,reserved_invoice_id:'inv'}],[]),false);
  assert.equal(canReviewItemBilling(row,[{...ready,unit_price_cents:null}],[]),false);
  assert.equal(canReviewItemBilling(row,[{...ready,completion_status:'open'}],[]),false);
  const bill = {id:'inv',contractor_id:'office',job_id:'j',status:'paid',invoice_type:'progress',
    line_items:[{job_work_item_id:'b'}]} as Invoice;
  const billed = {...ready,id:'b',billing_status:'invoiced',invoiced_invoice_id:'inv'} as JobWorkItem;
  assert.equal(canReviewItemBilling(row,[ready],[bill]),false);
  assert.equal(canReviewItemBilling(row,[ready,billed],[bill]),true);
  assert.equal(canReviewItemBilling(row,[ready,billed],[{...bill,invoice_type:'deposit'}]),false);
  assert.equal(canReviewItemBilling(row,[billed],[bill]),false);
});

test('workspace completion refuses a different company, a local edit, a closed job or a report/checklist before a write', async()=>{
  const {saveServiceCompletion}=await import('../../src/features/work/contractorJobWorkflow');
  const active={...job,job_type:'service_visit',status:'draft',job_status:'in_progress',updated_at:'2026-12-17'} as Inspection;
  const client={from:()=>assert.fail('unexpected write')} as never;
  for(const variant of [{job_status:'completed'},{job_status:undefined},{job_type:'inspection'},
    {status:'finalized'},{report_storage_path:'saved'},{contractor_id:'other'},{updated_at:''}])
    await assert.rejects(saveServiceCompletion(client,{...active,...variant} as Inspection,'now',{company:'office'}),/Job details/);
  await assert.rejects(saveServiceCompletion(client,active,'now',{company:'office',localDraft:job.id}),/Job details/);
});
