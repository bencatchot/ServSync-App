import type { SupabaseClient } from '@supabase/supabase-js';
import { isTravel, type Travel } from './plannedTravel';
import type { Scope } from './ledger';

export type PlannedCosts = { materialsCents: number; laborHoursHundredths: number; laborRateCents: number };
// Absent = legacy server, null = supported but no travel planned. Zero is a real value.
export type PlanReply = {kind:'plan'; costs:PlannedCosts|null; travelOnly?:true; revision:number; travel?:Travel|null}
  | {kind:'empty'; travelOnly?:true; travel?:null}
  | {kind:'unavailable'|'invalid'|'conflict'|'error'};

function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function parseJobPlan(data: unknown): PlanReply {
  if (!data || typeof data !== 'object') return {kind:'error'};
  const raw = data as Record<string, unknown>;
  const capability = raw.travel_only_supported===true && raw.travel!==undefined ? {travelOnly:true as const}:{};
  if (raw.kind === 'empty') return raw.travel===null ? {kind:'empty',travel:null,...capability} : {kind:'empty'};
  if (raw.kind === 'unavailable' || raw.kind === 'invalid' || raw.kind === 'conflict') return {kind:raw.kind};
  if (raw.kind !== 'plan' || !whole(raw.revision,1,2147483647)) return {kind:'error'};
  const travel=raw.travel;
  if (travel!==undefined && travel!==null && !isTravel(travel)) return {kind:'error'};
  const plan = {kind:'plan' as const, revision:raw.revision,...capability,...(travel!==undefined && {travel})};
  if (capability.travelOnly && raw.materials_cents===null && raw.labor_hours_hundredths===null && raw.labor_rate_cents===null)
    return {...plan,costs:null};
  if (!whole(raw.materials_cents,0,999999999) || !whole(raw.labor_hours_hundredths,0,1000000)
      || !whole(raw.labor_rate_cents,0,999999999)) return {kind:'error'};
  return {...plan, costs:{
    materialsCents:raw.materials_cents, laborHoursHundredths:raw.labor_hours_hundredths, laborRateCents:raw.labor_rate_cents,
  }};
}

export function jobPlanGateway(client: SupabaseClient, scope: Scope) {
  const args = {p_kind:scope.kind, p_id:scope.id};
  async function request(values: Record<string, unknown>): Promise<PlanReply> {
    try {
      const { data, error, status } = await client.rpc('servsync_owner_job_plan', { ...args, ...values });
      if (status === 401 || status === 403 || status === 404 || error?.code === '42501') return {kind:'unavailable'};
      return error ? {kind:'error'} : parseJobPlan(data);
    } catch { return {kind:'error'}; }
  }
  return {
    read: () => request({p_action:'read'}),
    async save(costs:PlannedCosts|null, revision:number, travel?:Travel|null):Promise<PlanReply> {
      // Keep the authenticated RPC signature. Only a capable read opts into this action.
      if (!costs && travel===undefined) return {kind:'invalid'};
      if (travel!=null && !isTravel(travel)) return {kind:'invalid'};
      const action = travel===undefined ? 'save' : 'save_mileage:'+JSON.stringify(travel);
      const reply = await request({p_action:action,p_revision:revision,p_materials_cents:costs?.materialsCents??null,
        p_labor_hours_hundredths:costs?.laborHoursHundredths??null,p_labor_rate_cents:costs?.laborRateCents??null});
      if (travel!==undefined && reply.kind==='plan' && (reply.travel===undefined || (reply.costs===null)!==(costs===null) ||
          !sameTravel(travel,reply.travel))) return {kind:'error'};
      return reply;
    },
  };
}

export function sameTravel(a:Travel|null,b:Travel|null) {
  if (!a || !b) return a===b;
  return a.mode===b.mode && a.miles===b.miles && a.rateMills===b.rateMills &&
    (a.mode==='total' || (b.mode==='trips' && a.visits===b.visits && a.store===b.store &&
      a.storeMiles===b.storeMiles && a.stops===b.stops));
}
