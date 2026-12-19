import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { jobPlanGateway,parseJobPlan } from '../../src/features/expenses/jobPlanGateway';

const plan = { kind:'plan', materials_cents:0, labor_hours_hundredths:2100, labor_rate_cents:5000, revision:1 };
test('plan parser keeps zero, accepts bounded integers, and ignores unrelated fields', () => {
  assert.deepEqual(parseJobPlan({...plan, other:'not part of plan'}), {kind:'plan',revision:1,
    costs:{materialsCents:0,laborHoursHundredths:2100,laborRateCents:5000}});
  for (const data of [{...plan, revision:0},{...plan,materials_cents:'50251'},{...plan,labor_hours_hundredths:1000001}]) {
    assert.deepEqual(parseJobPlan(data),{kind:'error'});
  }
  assert.deepEqual(parseJobPlan({kind:'empty'}),{kind:'empty'});
});
test('only the exact subject and bounded plan values cross the wire', async () => {
  const seen: Array<[string, Record<string,unknown>]> = [];
  const client = { rpc:async (name:string,args:Record<string,unknown>) => {
    seen.push([name,args]);
    return {data:args.p_action==='save'?plan:{kind:'empty'}};
  } } as unknown as SupabaseClient;
  const gateway = jobPlanGateway(client,{kind:'job',id:'synthetic-fake'});
  assert.deepEqual(await gateway.read(),{kind:'empty'});
  await gateway.save({materialsCents:0,laborHoursHundredths:2100,laborRateCents:5000},0);
  assert.deepEqual(seen,[
    ['servsync_owner_job_plan',{p_kind:'job',p_id:'synthetic-fake',p_action:'read'}],
    ['servsync_owner_job_plan',{p_kind:'job',p_id:'synthetic-fake',p_action:'save',p_revision:0,
      p_materials_cents:0,p_labor_hours_hundredths:2100,p_labor_rate_cents:5000}],
  ]);
});
test('gateway handles permission, stale revision, unavailable transport without forwarding details', async () => {
  const scope = {kind:'job',id:'synthetic-fake'} as const;
  const withReply = (rpc:()=>unknown) => jobPlanGateway({rpc} as unknown as SupabaseClient,scope);
  assert.deepEqual(await withReply(()=>({status:403,error:{message:'not public'}})).read(),{kind:'unavailable'});
  assert.deepEqual(await withReply(()=>({data:{kind:'conflict'}})).save({materialsCents:0,laborHoursHundredths:0,laborRateCents:0},0),{kind:'conflict'});
  assert.deepEqual(await withReply(()=>{throw Error('not public');}).read(),{kind:'error'});
});
