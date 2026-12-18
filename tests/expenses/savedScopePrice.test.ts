import test from 'node:test';
import assert from 'node:assert/strict';
import { savedScopePrice } from '../../src/features/expenses/savedScopePrice';
import type { ContractorWorkDraftEnvelope } from '../../src/features/drafts/durableDraftLaunchTypes';
import type { JobWorkItem } from '../../src/types';

const lines = [22000,8000].map((unit_price_cents,index)=>({
  id:'source-'+index, draft_id:'d', contractor_id:'company', title:'Fixture', description:'',
  line_type:'material', quantity:1, unit:'each', unit_price_cents, labor_hours:null, sort_order:index,
}));
const envelope = {
  draft:{id:'d',contractor_id:'company',title:'Synthetic job',status:'consumed',work_format:'standard',
    launched_job_id:'j',launched_job_id_snapshot:'j',launched_output_type:'job',
    labor_mode:'line_specific',labor_rate_cents:null,job_labor_hours:null},
  items:lines, launches:[],
} as unknown as ContractorWorkDraftEnvelope;
const scope = {draft:'d',company:'company',job:'j',items:lines.map((line,index)=>({
  ...line, id:'work-'+index, inspection_id:'j',source_type:'work_draft_item',source_key:'work-draft-item:'+index,
  completion_status:index===0?'open':'completed',billing_status:'unbilled',billable:true,
} as JobWorkItem)).reverse()};

test('first completion preserves the whole saved scope regardless of completion or reservation order',()=>{
  assert.equal(savedScopePrice(scope,envelope),30000);
  assert.equal(savedScopePrice(scope,{...envelope,draft:{...envelope.draft,labor_mode:'job_total',
    job_labor_hours:1.5,labor_rate_cents:6000}}),39000);
  const items=scope.items.map(i=>({...i,reserved_invoice_id:'partial'}));
  assert.equal(savedScopePrice({...scope,items},envelope),30000);
});
test('incomplete, changed and cross-job prices stay unavailable',()=>{
  for (const change of [{company:'other'},{draft:'other'},{job:'other'},{items:scope.items.slice(0,1)},
    {items:[scope.items[0],scope.items[0]]},{items:scope.items.map(i=>({...i,unit_price_cents:0}))}]) {
    assert.equal(savedScopePrice({...scope,...change},envelope),null);
  }
  assert.equal(savedScopePrice(scope,{...envelope,draft:{...envelope.draft,launched_job_id_snapshot:'other'}}),null);
});
