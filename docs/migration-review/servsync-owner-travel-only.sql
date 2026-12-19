-- REVIEW ONLY: after planned travel. No existing row is rewritten.
-- Rollback before commit: ROLLBACK. After use, withdraw the new UI first;
-- retain nullable rows and this reader until a reviewed data-preserving rollback.
-- Never synthesize zeros or delete an incomplete plan to restore NOT NULL.
begin;
set local lock_timeout='3s';
do $guard$
begin
  if (select md5(prosrc) from pg_proc where oid='public.servsync_owner_job_plan(text,uuid,text,integer,integer,integer,integer)'::regprocedure)
    is distinct from 'c17d7cb57db6954d8c63f40070797265' then raise exception 'Unexpected plan function. Stop and review.'; end if;
end
$guard$;
alter table servsync_expense_private.owner_job_plans
  alter column materials_cents drop not null,
  alter column labor_hours_hundredths drop not null,
  alter column labor_rate_cents drop not null,
  add constraint owner_plan_cost_group check
    (num_nonnulls(materials_cents,labor_hours_hundredths,labor_rate_cents) in (0,3));

create or replace function public.servsync_owner_job_plan(
  p_kind text, p_id uuid, p_action text,
  p_materials_cents integer default null,
  p_labor_hours_hundredths integer default null,
  p_labor_rate_cents integer default null,
  p_revision integer default null
) returns jsonb language plpgsql volatile security definer set search_path = pg_catalog
as $function$
declare
  denied constant jsonb := '{"kind":"unavailable"}'::jsonb;
  s record;
  actor uuid := auth.uid();
  plan servsync_expense_private.owner_job_plans%rowtype;
  plan_count integer;
  canonical_kind text;
  canonical_id uuid;
  args_match boolean;
  mileage_only boolean := num_nonnulls(p_materials_cents,p_labor_hours_hundredths,p_labor_rate_cents)=0;
  write_travel boolean := starts_with(p_action,'save_mileage:');
  travel jsonb;
  bad constant jsonb := '{"kind":"invalid"}'::jsonb;
  visits integer;
  stops integer;
  miles integer;
  store_miles integer;
  mills integer;
begin
  if actor is null or (auth.jwt()->>'is_anonymous')='true'
     or p_id is null or p_kind is null or p_kind not in ('draft','estimate','job')
     or p_action is null or (p_action not in ('read','save') and not write_travel) then return denied; end if;

  -- Require the signed-in profile to be the owner of the actual active workspace.
  -- Expense manager alone would also permit office staff and administrators.
  begin
    select w.* into strict s from servsync_expense_private.work_scope(p_kind,p_id) w
      join public.contractor_profiles cp
        on cp.id=w.contractor_id and cp.owner_user_id=actor and cp.account_status='active'
      join public.profiles actor_profile on actor_profile.id=actor and actor_profile.role='contractor'
      where w.manager and servsync_expense_private.enrolled(w.contractor_id,true);
  exception when no_data_found or too_many_rows then return denied;
  end;

  -- A consumed draft may use the scope helper's legacy fallback. For this new
  -- feature only accept it if an exact, same-workspace direct invoice still exists.
  if p_kind='draft' and s.estimate_id is null and s.job_id is null and not exists (
    select 1 from public.contractor_work_drafts d
    where d.id=p_id and d.contractor_id=s.contractor_id and (
      d.status='active' or (d.status='consumed' and d.launched_output_type='invoice'
        and d.launched_invoice_id=d.launched_invoice_id_snapshot and exists (
          select 1 from public.invoices i
          where i.id=d.launched_invoice_id and i.contractor_id=s.contractor_id
            and i.job_id is null and i.estimate_id is null))
    )
  ) then return denied; end if;

  -- Use the stable linked draft when unique; otherwise use the exact verified
  -- estimate or job. Ambiguous origins are kept separate rather than guessed.
  if coalesce(cardinality(s.draft_ids),0)>1 then return denied; end if;
  canonical_kind := case when s.draft_ids[1] is not null then 'draft'
    when s.estimate_id is not null then 'estimate' else 'job' end;
  canonical_id := coalesce(s.draft_ids[1],s.estimate_id,s.job_id);
  if canonical_id is null then return denied; end if;

  -- The POST action has a bounded typed payload, no addresses, labels or free text.
  if write_travel then
    if octet_length(p_action)>256 then return bad; end if;
    begin
      travel := nullif(substr(p_action,14)::jsonb,'null'::jsonb);
      if travel is not null then
        miles := (travel->>'miles')::integer;
        mills := (travel->>'rateMills')::integer;
        if miles is null or mills is null or miles not between 0 and 99999999 or mills not between 0 and 999999 then return bad; end if;
        if travel->>'mode'='total' then
          if travel<>jsonb_build_object('mode','total','miles',miles,'rateMills',mills) then return bad; end if;
        elsif travel->>'mode'='trips' then
          visits := (travel->>'visits')::integer;
          stops := (travel->>'stops')::integer;
          store_miles := (travel->>'storeMiles')::integer;
          if visits is null or visits not between 1 and 999 or stops is null or store_miles is null
            or store_miles not between 0 and 99999999 or stops not between 0 and 999
            or (travel->>'store') is null or travel->>'store' not in ('none','round','detour')
            or (travel->>'store'='none' and (stops<>0 or store_miles<>0))
            or (travel->>'store'<>'none' and stops=0)
            or (travel->>'store'='detour' and stops>visits)
            or miles::bigint*visits+store_miles::bigint*stops>99999999
            or travel<>jsonb_build_object('mode','trips','miles',miles,'rateMills',mills,'visits',visits,
              'store',travel->>'store','stops',stops,'storeMiles',store_miles)
          then return bad; end if;
        else return bad;
        end if;
      end if;
    exception when data_exception then return bad;
    end;
    p_action := 'save';
  end if;

  if p_action='save' then
    if mileage_only then
      if not write_travel then return bad; end if;
    elsif p_materials_cents is null or p_materials_cents not between 0 and 999999999
       or p_labor_hours_hundredths is null or p_labor_hours_hundredths not between 0 and 1000000
       or p_labor_rate_cents is null or p_labor_rate_cents not between 0 and 999999999
       or p_revision is null or p_revision<0 then return '{"kind":"invalid"}'::jsonb; end if;
    perform pg_advisory_xact_lock(hashtextextended('owner-job-plan:'||s.contractor_id||':'||canonical_kind||':'||canonical_id,0));
  end if;

  -- Reuse an earlier saved anchor when the verified chain acquires an alias.
  select count(*) into plan_count from servsync_expense_private.owner_job_plans op
  where op.contractor_id=s.contractor_id and (
    (op.anchor_kind='draft' and op.anchor_id=any(s.draft_ids)) or
    (op.anchor_kind='estimate' and op.anchor_id=s.estimate_id) or
    (op.anchor_kind='job' and op.anchor_id=s.job_id));
  if plan_count>1 then return denied; end if;
  select op.* into plan from servsync_expense_private.owner_job_plans op
  where op.contractor_id=s.contractor_id and (
    (op.anchor_kind='draft' and op.anchor_id=any(s.draft_ids)) or
    (op.anchor_kind='estimate' and op.anchor_id=s.estimate_id) or
    (op.anchor_kind='job' and op.anchor_id=s.job_id));

  if p_action='save' then
    -- Do not create empty rows or erase an existing cost estimate. A cleared
    -- mileage-only row keeps its revision to reject stale writes.
    if mileage_only and ((plan_count=0 and travel is null) or plan.materials_cents is not null) then
      return bad;
    end if;
    if plan_count=0 then
      if p_revision<>0 then return '{"kind":"conflict"}'::jsonb; end if;
      insert into servsync_expense_private.owner_job_plans
        (contractor_id,anchor_kind,anchor_id,materials_cents,labor_hours_hundredths,labor_rate_cents,planned_travel)
      values (s.contractor_id,canonical_kind,canonical_id,p_materials_cents,p_labor_hours_hundredths,p_labor_rate_cents,travel)
      on conflict do nothing returning * into plan;
      if not found then return '{"kind":"conflict"}'::jsonb; end if;
    else
      args_match := plan.materials_cents is not distinct from p_materials_cents
        and plan.labor_hours_hundredths is not distinct from p_labor_hours_hundredths and plan.labor_rate_cents is not distinct from p_labor_rate_cents
        and (not write_travel or plan.planned_travel is not distinct from travel);
      -- A lost response or a repeated no-op should not create another revision.
      if not args_match then
        if plan.revision<>p_revision then return '{"kind":"conflict"}'::jsonb; end if;
        update servsync_expense_private.owner_job_plans op
          set planned_travel=case when write_travel then travel else op.planned_travel end,
              materials_cents=p_materials_cents,labor_hours_hundredths=p_labor_hours_hundredths,
              labor_rate_cents=p_labor_rate_cents,revision=op.revision+1,updated_at=clock_timestamp()
        where op.contractor_id=plan.contractor_id and op.anchor_kind=plan.anchor_kind
          and op.anchor_id=plan.anchor_id and op.revision=p_revision returning op.* into plan;
        if not found then return '{"kind":"conflict"}'::jsonb; end if;
      end if;
    end if;
  elsif plan_count=0 then
    return '{"kind":"empty","travel":null,"travel_only_supported":true}'::jsonb;
  end if;

  return jsonb_build_object('kind','plan','travel_only_supported',true,'travel',plan.planned_travel,'materials_cents',plan.materials_cents,
    'labor_hours_hundredths',plan.labor_hours_hundredths,'labor_rate_cents',plan.labor_rate_cents,'revision',plan.revision);
end
$function$;
commit;
