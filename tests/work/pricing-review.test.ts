import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createBlankSharedDraftComposerDraft } from '../../src/features/drafts/draftComposerMappings';
import { createWorkComposerLineDraft } from '../../src/features/work-composer/workComposerDrafts';
import { customerEstimate, customerInvoice, defaults, needsDocument, pricingError, pricingIssue } from '../../src/features/work/pricingModel';
import { finishPricing, matchesReview } from '../../src/features/work/finishPricing';
import { equipmentDescription, equipmentText } from '../../src/features/work-composer/equipmentDescription';
import type { Consent } from '../../src/features/work/DeliveryReview';
import type { DocumentTools } from '../../src/features/work/PricingFields';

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

test('two $100 rows with optional fields blank preview until a specific entered field needs attention', () => {
  const labor = createWorkComposerLineDraft({line_title:'Labor', unit_price:'100'});
  const screen = createWorkComposerLineDraft({line_title:'Screen Material', line_type:'material', unit_price:'100.00'});
  const form = {...draft, line_items:[labor,screen]};
  assert.equal(pricingIssue(form,'estimate'),undefined);
  assert.equal(customerEstimate(form).total_cents,20000);
  for (const [edits, field] of [
    [{line_title:''},'description'], [{quantity:''},'quantity'], [{quantity:'-1'},'quantity'],
    [{quantity:'0'},'quantity'], [{unit_price:'typo'},'price'], [{labor_hours:'-1'},'hours'],
  ] as const) {
    const issue = pricingIssue({...form,line_items:[labor,{...screen,...edits}]},'estimate');
    assert.equal(issue?.index,1);
    assert.equal(issue?.field,field);
    assert.match(issue!.message,field === 'description' ? /Line 2.*description/ : /Line 2 · Screen Material/);
  }
  const third = createWorkComposerLineDraft({internal_notes:'do not discard'});
  assert.equal(pricingIssue({...form,line_items:[labor,screen,third]},'plan')?.index,2);
});

test('estimate and invoice guidance distinguishes pending, included and optional scope', () => {
  assert.equal(pricingIssue(draft,'invoice')?.index,1);
  const pending = {...draft, line_items:[line('Permit','')]};
  assert.equal(pricingIssue(pending,'estimate')?.field,'price');
  assert.equal(pricingIssue(pending,'plan'),undefined);
  const included = {...draft, line_items:[line('Disposal','0')], scope:''};
  assert.equal(pricingIssue(included,'estimate')?.field,'scope');
  assert.equal(pricingIssue(included,'invoice'),undefined);
  const taxed = {...included, pricingOptions:{...defaults,tax:'120'}};
  assert.equal(pricingIssue(taxed,'invoice')?.field,'tax');
  assert.equal(pricingIssue({...taxed,scope:'Fictional work'},'estimate'),undefined);
});

const priced = {...draft, line_items:[line('Work','1000')], pricingOptions: {
  ...defaults, discount:'10', discountType:'percentage' as const, tax:'8', due:'2027-03-01',
  terms:'Payment terms.', customerNotes:'Exclusions.',
}};
const invoice = customerInvoice(priced);
const saved = {...invoice, id:'the-invoice', contractor_id:'office', homeowner_user_id:'owner', home_id:'rental'};
const tools = {billing:true, invoiceSend:true, estimateSend:true, locals:[], connections:[{homeowner_user_id:'owner',status:'active'}]} as unknown as DocumentTools;
const request: Consent = {saveOnly:true,method:'save',days:30,email:'',draft:priced, kind:'invoice',
  company:'office', draftId:'the-plan', customer:'Fictional', property:'Rental'};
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
});

test('confirm and recover the saved draft without any issue or delivery RPC', async () => {
  const calls: string[] = [];
  const reader = { select:()=>reader, eq:()=>reader, single:async()=>({data:saved}) };
  const client = {from:()=>reader, rpc:async(name:string)=>{calls.push(name);throw new Error();}} as unknown as SupabaseClient;
  const output = {type:'invoice' as const,id:saved.id,record:saved};
  for (const current of [true,false,true]) {
    const result = await finishPricing(client,output,request,tools,()=>current);
    if (current) assert.match(result.message,/Nothing was sent/);
  }
  assert.deepEqual(calls,[]);
});

test('only explicit confirmation sends to the matching active homeowner and never repeats after a lost response', async () => {
  const calls: string[] = [];
  let record = saved;
  const reader = { select:()=>reader, eq:()=>reader, single:async()=>({data:record}) };
  let lost = true;
  const client = {from:()=>reader, rpc:async(name:string,args:unknown)=>{
    calls.push(name);
    assert.deepEqual(args,{p_invoice_id:saved.id});
    record = {...saved,status:'sent'};
    if (lost) throw new Error();
    return {data:{invoice_id:saved.id,status:'sent'}};
  }} as unknown as SupabaseClient;
  const output = {type:'invoice' as const,id:saved.id,record:saved};
  const send = {...request,saveOnly:false,method:'portal' as const};
  await finishPricing(client,output,send,{...tools,connections:[]},()=>true);
  await finishPricing(client,output,send,{...tools,invoiceSend:false},()=>true);
  assert.equal(calls.length,0);
  const result = await finishPricing(client,output,send,tools,()=>true);
  assert.match(result.message,/could not be confirmed/);
  await finishPricing(client,output,send,tools,()=>true);
  assert.deepEqual(calls,['servsync_send_invoice']);
  lost = false;
  record = saved;
  const success = await finishPricing(client,output,send,tools,()=>true);
  assert.equal(success.output.record.status,'sent');
  assert.equal(success.message,'Invoice sent.');
});

test('reviewed estimate uses only the exact active portal connection, with immutable first send evidence',async()=>{
  const input={...draft,line_items:[line('Work','120')]};
  const initial={...customerEstimate(input), id:'estimate-1', contractor_id:'office', homeowner_user_id:'owner', home_id:'rental'};
  let current=initial;
  const output={type:'estimate' as const,id:initial.id,record:initial};
  const consent={...request,draft:input,kind:'estimate' as const,saveOnly:false,method:'portal' as const};
  const reader={select:()=>reader,eq:()=>reader,single:async()=>({data:current})};
  const calls:string[]=[];
  const client={from:()=>reader,rpc:async(name:string,args:unknown)=>{
    calls.push(name);
    assert.deepEqual(args,{p_estimate_id:initial.id});
    current={...initial,status:'sent'};
    return {data:{estimate_id:initial.id,status:'sent'}};
  }} as unknown as SupabaseClient;
  await finishPricing(client,output,consent,{...tools,estimateSend:false},()=>true);
  assert.deepEqual(calls,[]);
  const response=await finishPricing(client,output,consent,tools,()=>true);
  assert.equal(response.output.record.status,'sent');
  await finishPricing(client,output,consent,tools,()=>true);
  assert.deepEqual(calls,['servsync_send_estimate']);
});

test('equipment text preserves customer prose, catalog data, identifiers, and private notes separately', () => {
  const prose = 'Install a replacement.\nCheck the seal.';
  const details = {prose,model:'M-Xy2',serial:'001-abc'};
  const text = equipmentText(details);
  assert.equal(text,prose+'\nModel: M-Xy2\nSerial number: 001-abc');
  assert.deepEqual(equipmentDescription(text),details);
  assert.equal(equipmentText({...equipmentDescription(text),model:'',serial:''}),prose);
  assert.deepEqual(equipmentDescription(equipmentText({...details,model:''})),{...details,model:''});
  const equipment = {...line('Pump','80'), line_type:'material' as const,
    labor_hours:'1.5',customer_description:text};
  const form = {...draft, labor_rate:'80',line_items:[equipment]};
  assert.equal(needsDocument(form),false);
  const specified = {...form,line_items:[{...equipment,model_spec:'Copper fitting'}]};
  assert.equal(needsDocument(specified),true);
  for(const doc of [customerEstimate(specified),customerInvoice(specified)]) {
    assert.equal(doc.line_items?.[0].customer_description,text);
    assert.equal(doc.line_items?.[0].model_spec,'Copper fitting');
    assert.equal(doc.total_cents,20000);
    assert.doesNotMatch(JSON.stringify(doc),/private vendor|private receipt/);
  }
});
