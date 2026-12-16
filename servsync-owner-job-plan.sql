-- Additive owner-only job planning extension. Sandbox-only rollout approval.
-- Apply as a single migration on the exact verified Sandbox backend.
create table if not exists servsync_expense_private.owner_job_plans (
  contractor_id uuid not null,
  anchor_kind text not null check (anchor_kind in ('draft','estimate','job')),
  anchor_id uuid not null,
  materials_cents integer not null check (materials_cents between 0 and 999999999),
  labor_hours_hundredths integer not null check (labor_hours_hundredths between 0 and 1000000),
  labor_rate_cents integer not null check (labor_rate_cents between 0 and 999999999),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (contractor_id,anchor_kind,anchor_id)
);
alter table servsync_expense_private.owner_job_plans enable row level security;
alter table servsync_expense_private.owner_job_plans force row level security;
revoke all on servsync_expense_private.owner_job_plans from public, anon, authenticated, service_role;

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
begin
  if actor is null or (auth.jwt()->>'is_anonymous')='true'
     or p_id is null or p_kind is null or p_kind not in ('draft','estimate','job')
     or p_action is null or p_action not in ('read','save') then return denied; end if;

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

  if p_action='save' then
    if p_materials_cents is null or p_materials_cents not between 0 and 999999999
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
    if plan_count=0 then
      if p_revision<>0 then return '{"kind":"conflict"}'::jsonb; end if;
      insert into servsync_expense_private.owner_job_plans
        (contractor_id,anchor_kind,anchor_id,materials_cents,labor_hours_hundredths,labor_rate_cents)
      values (s.contractor_id,canonical_kind,canonical_id,p_materials_cents,p_labor_hours_hundredths,p_labor_rate_cents)
      on conflict do nothing returning * into plan;
      if not found then return '{"kind":"conflict"}'::jsonb; end if;
    else
      args_match := plan.materials_cents=p_materials_cents
        and plan.labor_hours_hundredths=p_labor_hours_hundredths and plan.labor_rate_cents=p_labor_rate_cents;
      -- A lost response or a repeated no-op should not create another revision.
      if not args_match then
        if plan.revision<>p_revision then return '{"kind":"conflict"}'::jsonb; end if;
        update servsync_expense_private.owner_job_plans op
          set materials_cents=p_materials_cents,labor_hours_hundredths=p_labor_hours_hundredths,
              labor_rate_cents=p_labor_rate_cents,revision=op.revision+1,updated_at=clock_timestamp()
        where op.contractor_id=plan.contractor_id and op.anchor_kind=plan.anchor_kind
          and op.anchor_id=plan.anchor_id and op.revision=p_revision returning op.* into plan;
        if not found then return '{"kind":"conflict"}'::jsonb; end if;
      end if;
    end if;
  elsif plan_count=0 then
    return '{"kind":"empty"}'::jsonb;
  end if;

  return jsonb_build_object('kind','plan','materials_cents',plan.materials_cents,
    'labor_hours_hundredths',plan.labor_hours_hundredths,'labor_rate_cents',plan.labor_rate_cents,'revision',plan.revision);
end
$function$;
revoke all on function public.servsync_owner_job_plan(text,uuid,text,integer,integer,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.servsync_owner_job_plan(text,uuid,text,integer,integer,integer,integer) to authenticated;
notify pgrst, 'reload schema';
