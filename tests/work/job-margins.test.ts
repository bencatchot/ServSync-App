import test from 'node:test';
import assert from 'node:assert/strict';
import type { Invoice, Inspection, Estimate } from '../../src/types';
import { jobMargins } from '../../src/features/expenses/jobMargins';
import { workRecords } from '../../src/features/work/workRecords';

const job={id:'job',contractor_id:'fixture',estimate_id:'estimate',job_status:'in_progress'} as Inspection;
const estimate={id:'estimate',contractor_id:'fixture',inspection_id:'job',status:'accepted',subtotal_cents:100000,line_items:[{unit_price_cents:100000}]} as Estimate;
function invoice(id:string,subtotal:number,paid:number,status:Invoice['status']):Invoice {
  return {id,contractor_id:'fixture',estimate_id:'estimate',job_id:'job',status,subtotal_cents:subtotal,amount_paid_cents:paid,discount_cents:0,line_items:[{unit_price_cents:subtotal}]} as Invoice;
}
test('one job, two independent margins and cash to date, without counting void or unsent invoices',()=>{
  const deposit=invoice('deposit',20000,20000,'paid');
  const final=invoice('final',80000,10000,'partially_paid');
  const [row]=workRecords('fixture',[],[job],[estimate],[deposit,deposit,invoice('void',15000,0,'void'),invoice('draft',80000,0,'draft')]);
  assert.deepEqual(jobMargins(row,13000),{closed:false,projected:100000,billed:20000,collected:20000,
    projection:{profit:87000,percent:87},invoiced:{profit:7000,percent:35}});
  const [done]=workRecords('fixture',[],[{...job,job_status:'completed'}],[estimate],[deposit,final]);
  const actual=jobMargins(done,13000);
  assert.equal(actual.billed,100000);
  assert.equal(actual.collected,30000);
  assert.equal(actual.closed,true);
  assert.equal(actual.invoiced?.profit,87000);
  assert.equal(jobMargins(done,11234).projection?.profit,88766);
  assert.equal(jobMargins(done,11234).invoiced?.profit,88766);
  assert.equal(jobMargins(done,0).invoiced?.percent,100);
  assert.equal(jobMargins(done,null).invoiced,null);
  final.discount_cents=5000;
  assert.equal(jobMargins(done,13000).billed,95000);
});
test('no estimate, unpriced work and an intentional zero have distinct meanings',()=>{
  const [unpriced]=workRecords('fixture',[],[job],[{...estimate,line_items:[{...estimate.line_items![0],unit_price_cents:null}]}],[]);
  assert.equal(jobMargins(unpriced,0).projection,null);
  const [only]=workRecords('fixture',[],[job],[],[]);
  assert.equal(jobMargins(only,0).billed,null);
  const [zero]=workRecords('fixture',[],[job],[estimate],[invoice('zero',0,0,'sent')]);
  assert.deepEqual(jobMargins(zero,500).invoiced,{profit:-500,percent:null});
});

test('direct invoice completion follows only the saved plan and exact output, independently of payment',()=>{
  const doc={...invoice('direct',20000,20000,'paid'),job_id:null,estimate_id:null};
  const launch={contractorId:'fixture',draftId:'plan',status:'consumed',outputAvailable:true,
    launchedOutputType:'invoice',liveOutputId:doc.id,outputIdSnapshot:doc.id} as Parameters<typeof workRecords>[1][number];
  const rows=workRecords('fixture',[launch],[],[],[doc,doc]);
  assert.equal(rows.length,1);
  const [row]=rows;
  const status={draft:'plan',invoice:'direct',revision:null,closed:false};
  const before={can_change:true,jobs:[status]};
  const after={can_change:false,jobs:[{...status,revision:'v1',closed:true}]};
  assert.equal(jobMargins(row,1234).closed,null);
  assert.equal(jobMargins(row,1234,before).closed,false);
  assert.equal(jobMargins(row,1234,after).closed,true);
  assert.equal(jobMargins(row,1234,after).invoiced?.profit,18766);
  assert.equal(jobMargins(row,1234,{...after,jobs:[{...after.jobs[0],invoice:'other'}]}).closed,null);
  assert.equal(jobMargins(row,1234,{...after,jobs:[{...after.jobs[0],draft:'other'}]}).closed,null);
});
