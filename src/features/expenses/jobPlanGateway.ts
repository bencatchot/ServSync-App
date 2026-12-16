import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scope } from './ledger';

export type PlannedCosts = { materialsCents: number; laborHoursHundredths: number; laborRateCents: number };
export type PlanReply = {kind:'plan'; costs:PlannedCosts; revision:number}
  | {kind:'empty'|'unavailable'|'invalid'|'conflict'|'error'};

function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function parseJobPlan(data: unknown): PlanReply {
  if (!data || typeof data !== 'object') return {kind:'error'};
  const raw = data as Record<string, unknown>;
  if (raw.kind === 'empty' || raw.kind === 'unavailable' || raw.kind === 'invalid' || raw.kind === 'conflict') return {kind:raw.kind};
  if (raw.kind !== 'plan' || !whole(raw.materials_cents,0,999999999) || !whole(raw.labor_hours_hundredths,0,1000000)
      || !whole(raw.labor_rate_cents,0,999999999) || !whole(raw.revision,1,2147483647)) return {kind:'error'};
  return {kind:'plan', revision:raw.revision, costs:{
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
    save: (costs:PlannedCosts, revision:number) => request({p_action:'save', p_revision:revision,
      p_materials_cents:costs.materialsCents, p_labor_hours_hundredths:costs.laborHoursHundredths, p_labor_rate_cents:costs.laborRateCents}),
  };
}
