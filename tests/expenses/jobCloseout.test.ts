import assert from 'node:assert/strict';
import test from 'node:test';
import type { Estimate, Invoice } from '../../src/types';
import { billingToDate, compareJobCloseout, hundredths, jobCloseoutFacts } from '../../src/features/expenses/jobCloseout';

const quote = { status: 'accepted', subtotal_cents: 250000, line_items: [{ unit_price_cents: 250000 }] } as Estimate;
const invoice = (id: string, status: Invoice['status'], paid: number, tax = 0): Invoice => ({
  id, status, amount_paid_cents: paid, total_cents: 250000, tax_cents: tax,
} as Invoice);

test('porch-style fictional quote compares planned materials and labor without adding them to actuals', () => {
  const progress = invoice('a', 'partially_paid', 100000);
  const facts = jobCloseoutFacts({ estimates: [quote], invoices: [progress, progress, invoice('b','draft',0), invoice('c','void',0)] });
  assert.deepEqual(facts, { quote: 250000, quoteStatus: 'accepted', collected: 100000, collectedWithoutTax: 100000 });
  assert.deepEqual(compareJobCloseout(facts, 48000, '502.51', '21', '75'), {
    planned: 207751, plannedLabor: 157500, actual: 48000, projectedMargin: 42249,
    costVariance: -159751, collectedLessCosts: 52000,
  });
});

test('an unsent estimate is clearly planning; absent spending assumptions never become zero', () => {
  const facts = jobCloseoutFacts({ estimates: [{ ...quote, status: 'draft' }], invoices: [] });
  assert.equal(facts.quoteStatus, 'draft');
  assert.equal(facts.collected, 0);
  assert.equal(compareJobCloseout(facts, 0, '', '0', '').projectedMargin, null);
  assert.equal(compareJobCloseout(facts, 0, '0', '1', '').projectedMargin, null);
  assert.equal(compareJobCloseout(facts, 0, '0', '0', '').projectedMargin, 250000);
  assert.equal(compareJobCloseout(facts, 0, '1.23', '1.50', '2.99').planned, 572);
});

test('partial taxable collections are real gross cash, not verified pre-tax revenue', () => {
  const facts = jobCloseoutFacts({ estimates: [quote], invoices: [invoice('a','partially_paid',50000,5000)] });
  assert.equal(facts.collected, 50000);
  assert.equal(compareJobCloseout(facts, 1200, '1', '1', '1').collectedLessCosts, null);
});

test('unknown or conflicting recorded amounts do not become zero', () => {
  for (const invoices of [
    [invoice('a','void',1)], [invoice('a','paid',2000)], [invoice('a','partially_paid',0)],
    [invoice('a','partially_paid',260000)], [invoice('a','partially_paid',1000), invoice('a','partially_paid',2000)],
  ]) assert.equal(jobCloseoutFacts({ estimates: [quote], invoices }).collected, null);
  assert.equal(jobCloseoutFacts({ estimates: [quote], invoices: [], unavailable: true }).quote, null);
  assert.equal(jobCloseoutFacts({ estimates: [{ ...quote, line_items: [] }], invoices: [] }).quote, null);
  assert.equal(hundredths('12.345'), null);
  assert.equal(hundredths('-1'), null);
});

test('separately issued deposit and progress payments sum once; accepted quote wins', () => {
  const deposit = { ...invoice('deposit','paid',25000), total_cents:25000 };
  const progress = invoice('progress','partially_paid',100000);
  const facts = jobCloseoutFacts({
    estimates: [{ ...quote, status:'draft', subtotal_cents:200000 }, quote],
    invoices:[progress, deposit, progress, invoice('unsent','draft',0)],
  });
  assert.equal(facts.collected,125000);
  assert.equal(facts.quote,250000);
});

test('issued pre-tax margin uses distinct invoices, excluding drafts and voids; incomplete evidence remains unknown',()=>{
  const part={...invoice('part','paid',20000),subtotal_cents:20000,total_cents:20000,discount_cents:0,line_items:quote.line_items};
  const final={...invoice('final','sent',0,5000),subtotal_cents:85000,discount_cents:5000,total_cents:85000,line_items:quote.line_items};
  assert.deepEqual(billingToDate({invoices:[part,part,final,invoice('v','void',0),invoice('d','draft',0)]}),
    {issued:true,billed:100000,unpaid:true,unsent:true});
  for(const invoices of [[],[invoice('d','draft',0)],[part,{...part,status:'void' as const}],[{...final,line_items:[]}],
    [final,{...final,total_cents:1}],[{...part,discount_cents:-1}],[{...part,subtotal_cents:0}]])
    assert.equal(billingToDate({invoices}).billed,null);
});
