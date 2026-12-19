import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { blankTravel,isTravel,plannedTravel,travelInputs,type TravelInput } from '../../src/features/expenses/plannedTravel';
import { jobPlanGateway,parseJobPlan } from '../../src/features/expenses/jobPlanGateway';

const total={...blankTravel,total:'30',rate:'.50'};
const trips:TravelInput={...total,mode:'trips',visits:'2',round:'12',store:'round',storeMiles:'6'};
test('exclusive totals, repeated visits, separate store runs and extra miles only',()=>{
  for (const input of [total,trips,{...trips,store:'detour' as const,storeMiles:'3',stops:'2'}]) {
    const r=plannedTravel(input,7000,30000);
    assert.equal(r.trip,1500);
    assert.equal(r.total,8500);
    assert.equal(r.margin,21500);
    assert.deepEqual(plannedTravel(travelInputs(r.travel),7000,30000),r);
  }
  assert.equal(plannedTravel({...trips,mode:'total',total:'100'},7000,30000).trip,5000);
  assert.equal(plannedTravel({...trips,store:'none'},7000,30000).trip,1200);
  assert.equal(plannedTravel({...trips,store:'detour',stops:'3'},7000,30000).margin,null);
  assert.equal(plannedTravel({...trips,store:'none',round:'1',visits:'2',rate:'.675'},0,30000).trip,135);
});
test('missing, invalid and zero inputs stay distinct',()=>{
  assert.equal(plannedTravel(blankTravel,7000,30000).trip,null);
  assert.equal(plannedTravel(blankTravel,7000,30000).margin,23000);
  assert.equal(plannedTravel(total,null,30000).trip,1500);
  assert.equal(plannedTravel(total,null,30000).margin,28500);
  assert.equal(plannedTravel(total,null,30000).mileageOnly,true);
  assert.equal(plannedTravel(total,null,30000).total,1500);
  assert.equal(plannedTravel(total,0,30000).mileageOnly,false);
  assert.equal(plannedTravel(total,'incomplete',30000).margin,null);
  assert.equal(plannedTravel(blankTravel,null,30000).margin,null);
  assert.equal(plannedTravel(total,null,null).margin,null);
  assert.equal(plannedTravel({...total,rate:''},null,30000).margin,null);
  assert.equal(plannedTravel({...total,rate:'0'},null,30000).margin,30000);
  assert.equal(plannedTravel({...total,total:'26.86'},null,30000).margin,28657);
  assert.equal(plannedTravel(trips,null,1000).margin,-500);
  assert.equal(plannedTravel(total,7000,null).margin,null);
  assert.equal(plannedTravel({...total,total:'0'},0,0).trip,0);
  assert.equal(plannedTravel({...total,rate:'0'},0,0).trip,0);
  for(const input of [{...total,total:''},{...total,rate:''},{...total,rate:'-1'},{...total,rate:'0.0123'},
    {...trips,visits:'1.2'},{...trips,stops:'0'},{...trips,round:'999999.99'}]) {
    const result=plannedTravel(input,7000,30000);
    assert.ok(result.issue);
    assert.equal(result.total,null);
    assert.equal(result.margin,null);
  }
});
test('travel storage requires explicit support, exact confirmation and numeric fields only',async()=>{
  const travel=plannedTravel(trips,7000,30000).travel!;
  const costs={materialsCents:4000,laborHoursHundredths:100,laborRateCents:3000};
  const data={kind:'plan',materials_cents:4000,labor_hours_hundredths:100,labor_rate_cents:3000,revision:1};
  assert.equal(isTravel({...travel,address:'Fictional'}),false);
  assert.equal(parseJobPlan({...data,travel:{...travel,miles:-1}}).kind,'error');
  const action:string[]=[];
  const g=jobPlanGateway({rpc:async(_:string,args:{p_action:string})=>{
    action.push(args.p_action);
    return {data:action.length===1?data:{...data,travel}};
  }} as unknown as SupabaseClient,{kind:'job',id:'fixture'});
  assert.equal((await g.save(costs,0,travel)).kind,'error');
  assert.equal((await g.save(costs,0,travel)).kind,'plan');
  assert.equal(action[0],action[1]);
  assert.deepEqual(JSON.parse(action[0].slice(13)),travel);
});

test('only a capable plan can represent unknown labor and materials, including after a retry',async()=>{
  const travel=plannedTravel(total,null,30000).travel!;
  const row={kind:'plan',revision:1,travel,materials_cents:null,labor_rate_cents:null,labor_hours_hundredths:null};
  assert.equal(parseJobPlan(row).kind,'error');
  const supported={...row,travel_only_supported:true};
  assert.equal(parseJobPlan({...supported,materials_cents:0}).kind,'error');
  assert.deepEqual(parseJobPlan(supported),{kind:'plan',revision:1,travel,costs:null,travelOnly:true});
  const sent:Record<string,unknown>[]=[];
  const gateway=jobPlanGateway({rpc:async(_:string,args:Record<string,unknown>)=>{
    sent.push(args);
    if(sent.length===1)throw new Error('lost response');
    return {data:sent.length===2?supported:{...supported,materials_cents:0,labor_hours_hundredths:0,labor_rate_cents:0}};
  }} as unknown as SupabaseClient,{kind:'draft',id:'fixture'});
  assert.equal((await gateway.save(null,0,travel)).kind,'error');
  assert.equal((await gateway.save(null,0,travel)).kind,'plan');
  assert.deepEqual(sent[0],sent[1]);
  assert.equal(sent[1].p_materials_cents,null);
  assert.equal(sent[1].p_labor_hours_hundredths,null);
  assert.equal(sent[1].p_labor_rate_cents,null);
  assert.equal((await gateway.save(null,0,travel)).kind,'error');
});
