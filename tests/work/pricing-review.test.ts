import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createBlankSharedDraftComposerDraft } from '../../src/features/drafts/draftComposerMappings';
import { createWorkComposerLineDraft } from '../../src/features/work-composer/workComposerDrafts';
import { customerEstimate, customerInvoice, defaults, needsDocument, pricingError } from '../../src/features/work/pricingModel';
import { canDeliver, finishPricing, matchesReview } from '../../src/features/work/finishPricing';
import type { DocumentTools } from '../../src/features/work/PricingFields';
import type { Consent } from '../../src/features/work/DeliveryReview';

const line = (description: string, price: string) => createWorkComposerLineDraft({
  description, line_title: description, unit_price: price, internal_notes: 'private vendor',
});
const draft = createBlankSharedDraftComposerDraft({
  title: 'Faucet', scope: 'A separate invoice will follow after installation.',
  subject_type: 'connected', homeowner_user_id: 'owner', home_id: 'rental',
  notes: 'private receipt', line_items: [line('Work','120'),line('Permit',''),line('Disposal','0')],
});

test('a customer projection never promotes private notes, prices pending work or changes an intentional zero', () => {
  assert.equal(pricingError(draft, 'estimate'), '');
  assert.match(pricingError(draft, 'invoice'), /Price every line/);
  assert.equal(needsDocument(draft), false);
  const estimate = customerEstimate(draft);
  assert.deepEqual(estimate.line_items?.map(l => l.unit_price_cents), [12000,null,0]);
  assert.equal(estimate.total_cents,12000);
  assert.doesNotMatch(JSON.stringify(estimate), /private/);
});

const priced = {...draft, line_items:[line('Work','1000')], pricingOptions: {
  ...defaults, discount:'10', discountType:'percentage' as const, tax:'8', due:'2027-03-01',
  terms:'Payment terms.', customerNotes:'Exclusions.',
}};
const invoice = customerInvoice(priced);
const saved = {...invoice, id:'the-invoice', contractor_id:'office', homeowner_user_id:'owner', home_id:'rental'};
const request: Consent = {draft:priced, kind:'invoice', method:'portal', email:'', days:30, saveOnly:false,
  company:'office', draftId:'the-plan', customer:'Fictional', property:'Rental'};
const tools = {billing:true, invoiceSend:true, connections:[{status:'active',homeowner_user_id:'owner'}]} as DocumentTools;

test('discount precedes tax, and terms and the due date survive the customer projection', () => {
  assert.equal(needsDocument(priced),true);
  assert.equal(pricingError(priced,'invoice'),'');
  assert.equal(invoice.discount_cents,10000);
  assert.equal(invoice.tax_cents,7200);
  assert.equal(invoice.total_cents,97200);
  assert.match(invoice.due_at!,/^2027-03-01/);
  assert.equal(invoice.notes,'Exclusions.');
  assert.equal(invoice.terms,'Payment terms.');
  assert.doesNotMatch(JSON.stringify(invoice),/private/);
  assert.equal(customerEstimate(priced).total_cents,100000);
  const formatted = {...priced, pricingOptions:{...defaults, tax:'8%',discount:'$100.00'}};
  assert.equal(pricingError(formatted,'invoice'),'');
  assert.equal(customerInvoice(formatted).total_cents,invoice.total_cents);
  assert.match(pricingError({...priced,pricingOptions:{...defaults,tax:'101%'}},'invoice'),/100/);
});

test('review fails closed for the wrong property, changed terms or price, a linked invoice, payments or issuance', () => {
  assert.equal(matchesReview(saved,invoice,request),true);
  for (const change of [{home_id:'main'}, {terms:''}, {tax_cents:0}, {total_cents:0}, {estimate_id:'approved'},
    {amount_paid_cents:500}, {status:'sent' as const}, {line_items:[]}]) {
    assert.equal(matchesReview({...saved,...change},invoice,request),false);
  }
  assert.equal(canDeliver(request,tools),true);
  assert.equal(canDeliver(request,{...tools,billing:false}),false);
  assert.equal(canDeliver(request,{...tools,connections:[]}),false);
});

test('save-only recovery, revoked access and stale context do not dispatch, ambiguous portal result is never auto-retried', async () => {
  const calls: string[] = [];
  const reader = { select:()=>reader, eq:()=>reader, single:async()=>({data:saved}) };
  const client = {from:()=>reader, rpc:async(name:string,args:unknown)=>{
    calls.push(name);
    assert.deepEqual(args,{p_invoice_id:saved.id});
    return {error:new Error('lost response')};
  }} as unknown as SupabaseClient;
  const output = {type:'invoice' as const,id:saved.id,record:saved};
  const recovery = await finishPricing(client,output,{...request,saveOnly:true},tools,()=>true);
  assert.match(recovery.message,/Nothing was sent/);
  await finishPricing(client,output,request,{...tools,invoiceSend:false},()=>true);
  await finishPricing(client,output,request,tools,()=>false);
  assert.deepEqual(calls,[]);
  const result = await finishPricing(client,output,request,tools,()=>true);
  assert.deepEqual(calls,['servsync_send_invoice']);
  assert.match(result.message,/could not be confirmed/);
  assert.equal(result.retrySave,undefined);
});
