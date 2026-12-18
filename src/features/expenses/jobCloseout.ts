import type { RouteProperty } from './RoadMileage';
import type { SavedScope } from './savedScopePrice';
import { formatMoney } from '../../utils/format';
import type { Estimate, Invoice } from '../../types';
import type { WorkRecord } from '../work/workRecords';

const issued = new Set<Invoice['status']>(['sent', 'viewed', 'partially_paid', 'overdue', 'paid']);
const quoteStatus = new Set<Estimate['status']>(['draft', 'sent', 'accepted']);
const cents = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

function priced(est: Estimate | Invoice) {
  return cents(est.subtotal_cents) && Boolean(est.line_items?.length) &&
    est.line_items?.every(line => cents(line.unit_price_cents)) &&
    !(est.job_labor_hours && !cents(est.labor_rate_cents));
}

export function jobCloseoutFacts(row: Pick<WorkRecord, 'estimates' | 'invoices' | 'unavailable'>) {
  if (row.unavailable) return { quote: null, quoteStatus: null, collected: null, collectedWithoutTax: null };
  const quotes = row.estimates.filter(e => quoteStatus.has(e.status));
  const accepted = quotes.filter(e => e.status === 'accepted');
  const quote = accepted.length === 1 ? accepted[0] : quotes.length === 1 ? quotes[0] : undefined;
  const validQuote = quote && priced(quote) ? quote : undefined;
  const invoiceGroups = new Map<string, Invoice>();
  let uncertain = false;
  for (const invoice of row.invoices) {
    const previous = invoiceGroups.get(invoice.id);
    if (previous && (previous.status !== invoice.status || previous.amount_paid_cents !== invoice.amount_paid_cents ||
      previous.total_cents !== invoice.total_cents || previous.tax_cents !== invoice.tax_cents)) uncertain = true;
    invoiceGroups.set(invoice.id, invoice);
  }
  let collected = 0;
  let taxableCollections = false;
  for (const i of invoiceGroups.values()) {
    if (!issued.has(i.status)) {
      // Non-issued rows with money need investigation, not an assumed zero or refund.
      if (i.amount_paid_cents !== 0) uncertain = true;
      continue;
    }
    if (!cents(i.amount_paid_cents) || !cents(i.total_cents) || i.amount_paid_cents > i.total_cents ||
      (i.status === 'paid' && i.amount_paid_cents !== i.total_cents) ||
      (i.status === 'partially_paid' && (!i.amount_paid_cents || i.amount_paid_cents >= i.total_cents))) {
      uncertain = true;
      continue;
    }
    collected += i.amount_paid_cents;
    if (i.amount_paid_cents > 0 && i.tax_cents !== 0) taxableCollections = true;
  }
  if (!cents(collected)) uncertain = true;
  return {
    quote: validQuote?.subtotal_cents ?? null,
    quoteStatus: validQuote?.status ?? null,
    collected: uncertain ? null : collected,
    // No guessing which part of a partial payment represents sales tax.
    collectedWithoutTax: uncertain || taxableCollections ? null : collected,
  };
}

export type JobPlanContext = Pick<WorkRecord, 'estimates' | 'invoices' | 'unavailable'> & { routeProperty?:RouteProperty; workingPrice?:number|null; savedScope?:SavedScope };

// A missing working price is different from a job that only has an estimate.
export function recordedJobResults(row: JobPlanContext, costs: number | null) {
  const facts = jobCloseoutFacts(row);
  const working = row.workingPrice !== undefined;
  const price = working ? row.workingPrice : facts.quote;
  const basis = row.savedScope ? 'Saved working price' : working ? 'Working price' : facts.quoteStatus === 'accepted' ? 'Accepted estimate'
    : facts.quoteStatus === 'draft' ? 'Unsent estimate' : 'Estimate';
  const billing = billingToDate(row);
  const lessCosts = (value: unknown) => cents(value) && cents(costs) ? value - costs : null;
  return {
    ...facts, ...billing, basis, quote: cents(price) ? price : null,
    showPrice: Boolean(row.savedScope) || working || facts.quote !== null || !billing.issued,
    billingUnavailable: Boolean(row.unavailable),
    costs: cents(costs) ? costs : null,
    priceLessCosts: lessCosts(price),
    billedLessCosts: lessCosts(billing.billed),
    collectedLessCosts: lessCosts(facts.collectedWithoutTax),
  };
}

export function hundredths(text: string) {
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

export function compareJobCloseout(facts: ReturnType<typeof jobCloseoutFacts>, recordedCosts: number, materials: string, hours: string, rate: string) {
  const plannedMaterials = hundredths(materials), plannedHours = hundredths(hours), hourlyCost = hundredths(rate);
  const laborProduct = plannedHours === null || (plannedHours > 0 && hourlyCost === null) ? null
    : plannedHours * (hourlyCost ?? 0);
  const plannedLabor = cents(laborProduct) ? Math.round(laborProduct / 100) : null;
  const planned = plannedMaterials === null || plannedLabor === null ? null : plannedMaterials + plannedLabor;
  const actual = cents(recordedCosts) ? recordedCosts : null;
  return {
    planned, plannedLabor, actual,
    projectedMargin: facts.quote === null || planned === null ? null : facts.quote - planned,
    costVariance: planned === null || actual === null ? null : actual - planned,
    collectedLessCosts: facts.collectedWithoutTax === null || actual === null ? null : facts.collectedWithoutTax - actual,
  };
}

// Only issued, priced, reconciled invoices are revenue here. Never add the quote.
export function billingToDate(row: Pick<WorkRecord,'invoices'|'unavailable'>) {
  const invoices = row.invoices.filter(i=>issued.has(i.status));
  const totals = new Map<string,number>();
  let known = !row.unavailable && invoices.length > 0;
  for (const i of invoices) {
    const amount = i.subtotal_cents - i.discount_cents;
    if (!i.id || !priced(i) || !cents(i.discount_cents) || !cents(amount) || !cents(i.tax_cents) ||
      amount + i.tax_cents !== i.total_cents || (totals.has(i.id) && totals.get(i.id) !== amount)) known = false;
    totals.set(i.id, amount);
  }
  if (row.invoices.some(i=>!issued.has(i.status) && totals.has(i.id))) known = false;
  const sum = [...totals.values()].reduce((total,n)=>total+n,0);
  return {
    billed: known && cents(sum) ? sum : null,
    issued: invoices.length > 0,
    unpaid: invoices.some(i=>i.amount_paid_cents < i.total_cents),
    unsent: row.invoices.some(i=>i.status==='draft'),
  };
}

export const cash = (n:number|null) => n===null ? 'Unknown' : (n<0?'-':'') + formatMoney(Math.abs(n));
