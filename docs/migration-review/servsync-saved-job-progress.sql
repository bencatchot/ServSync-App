-- Sandbox follow-on to servsync-direct-job-status.sql. No backfill or new execution grants.
begin;
set local lock_timeout='3s';
do $$
begin
  if (select md5(prosrc) from pg_proc where oid='public.servsync_direct_job_states(uuid,text,uuid,uuid,uuid)'::regprocedure)
    is distinct from '34c921fc5629f07fefffc8644908f461'
    or (select md5(prosrc) from pg_proc where oid='public.servsync_launch_work_draft(uuid,text,uuid)'::regprocedure)
    is distinct from '7e90e0745825a583bcb7a304a9270b57'
    or (select md5(prosrc) from pg_proc where oid='public.servsync_private_launch_work_draft_as_job(public.contractor_work_drafts)'::regprocedure)
    is distinct from 'd4dcc20ade15525baf8109fffa48fdd4'
    or (select md5(prosrc) from pg_proc where oid='public.servsync_create_partial_invoice_from_job(uuid,uuid[])'::regprocedure)
    is distinct from '92aa7632f333e7185b5d1ebf9133553e' then raise exception 'Unexpected Work contracts'; end if;
end $$;

create table public.servsync_saved_job_progress (
  draft_id uuid primary key references public.contractor_work_drafts(id) on delete cascade,
  job_id uuid unique,
  closed_at timestamptz,
  last_actor uuid references public.profiles(id) on delete set null,
  last_request uuid not null,
  last_action text not null,
  revision uuid not null default gen_random_uuid(),
  check (job_id is null or closed_at is null)
);
alter table public.servsync_saved_job_progress enable row level security;
revoke all on public.servsync_saved_job_progress from public,anon,authenticated,service_role;

-- The normal save, discard and launch paths lock/update the parent before
-- changing its lines. Leave profile/FK cleanup and unrelated columns alone.
create function public.servsync_guard_closed_saved_job() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.servsync_saved_job_progress where draft_id=old.id and closed_at is not null) then
    raise exception 'Reopen this job before editing.' using errcode='PT409';
  end if;
  return new;
end $$;
revoke all on function public.servsync_guard_closed_saved_job() from public,anon,authenticated,service_role;
create trigger servsync_guard_closed_saved_job before update of status,title,scope_description,private_notes,
  intended_output,work_format,labor_mode,labor_rate_cents,job_labor_hours on public.contractor_work_drafts
  for each row when (old.status='active') execute function public.servsync_guard_closed_saved_job();

create or replace function public.servsync_direct_job_states(
  p_contractor_id uuid, p_action text default 'list', p_draft_id uuid default null,
  p_invoice_id uuid default null, p_revision uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  can_change boolean;
  prior public.servsync_direct_job_status;
  result jsonb;
  plans jsonb;
  origin public.contractor_work_drafts;
  state public.servsync_saved_job_progress;
  item_id uuid;
  item_key text;
  linked uuid;
  current_version uuid;
begin
  if actor is null or public.current_user_can_access_contractor(p_contractor_id) is not true
    or public.servsync_private_can_create_work_draft_invoice(p_contractor_id) is not true then
    raise insufficient_privilege;
  end if;
  can_change := public.current_user_can_write_contractor_jobs(p_contractor_id) is true
    and exists(select 1 from public.contractor_profiles where id=p_contractor_id and owner_user_id=actor);
  -- Bind an explicit completion to a saved item, never a title or client row index.
  if p_action in ('close_plan','reopen_plan') or p_action ~ '^complete_(plan|work):[0-9a-f-]{36}$' then
    if not can_change or p_invoice_id is not null or p_revision is null then raise insufficient_privilege; end if;
    select * into origin from public.contractor_work_drafts
      where contractor_id=p_contractor_id and id=p_draft_id and work_format='standard'
        and legacy_inspection_id is null and launched_estimate_id_snapshot is null
        and launched_invoice_id_snapshot is null
      for update;
    if not found then raise insufficient_privilege; end if;
    select * into state from public.servsync_saved_job_progress where draft_id=origin.id;
    current_version:=md5(origin.id::text||':'||extract(epoch from origin.updated_at)::text||':'||coalesce(state.revision::text,''))::uuid;
    if state.last_request=p_revision and state.last_action=p_action and state.last_actor=actor then
      null; -- committed reply was lost. Return current state without replaying a side effect.
    elsif p_revision is distinct from current_version then
      raise exception 'Refresh saved work.' using errcode='PT409';
    else
      if p_action like 'complete_work:%' then
        if origin.status<>'consumed' or origin.launched_output_type is distinct from 'job'
           or origin.launched_job_id is null or origin.launched_job_id is distinct from origin.launched_job_id_snapshot
           or state.job_id is distinct from origin.launched_job_id then raise insufficient_privilege; end if;
        linked:=origin.launched_job_id;
        item_id:=split_part(p_action,':',2)::uuid;
      else
        if origin.status<>'active' or origin.intended_output is not null
          or origin.launched_output_type is not null or origin.launched_job_id_snapshot is not null
          or origin.service_request_id is not null or state.job_id is not null then raise insufficient_privilege; end if;
        if (state.closed_at is not null) <> (p_action='reopen_plan') then
          raise exception 'Check the current job status.' using errcode='PT409';
        end if;
        if p_action like 'complete_plan:%' then
          select source_key into item_key from (
            select i.id,'work-draft-item:'||(row_number() over(order by i.sort_order,i.created_at,i.id)-1)::text source_key
            from public.contractor_work_draft_items i where i.draft_id=origin.id and i.contractor_id=p_contractor_id
          ) lines where id=split_part(p_action,':',2)::uuid;
          if item_key is null then raise insufficient_privilege; end if;
          -- Launch only for an explicit first completion. Existing validator checks
          -- the customer, property, jobs permission and unique launch ledger.
          update public.contractor_work_drafts set intended_output='job' where id=origin.id;
          linked:=(public.servsync_launch_work_draft(origin.id,'job',gen_random_uuid())->>'job_id')::uuid;
          select id into strict item_id from public.job_work_items
            where inspection_id=linked and contractor_id=p_contractor_id and source_type='work_draft_item' and source_key=item_key;
        end if;
      end if;
      if linked is not null then
        perform 1 from public.inspections where id=linked and contractor_id=p_contractor_id
          and status='draft' and job_status in ('draft','in_progress','scheduled') and job_type='service_visit'
          and estimate_id is null and service_request_id is null and report_storage_path is null for update;
        if not found then raise exception 'Check the linked job.' using errcode='PT409'; end if;
        update public.job_work_items set completion_status='completed',work_state='completed',
          completed_by=actor,completed_at=clock_timestamp()
          where id=item_id and inspection_id=linked and contractor_id=p_contractor_id
          and source_type='work_draft_item' and work_state in ('open','in_progress')
          and completion_status='open' and billing_status='unbilled' and billable
          and not approval_required and approval_status='not_required'
          and reserved_invoice_id is null and invoiced_invoice_id is null;
        if not found then raise exception 'Check this work item.' using errcode='PT409'; end if;
        update public.inspections set job_status='in_progress' where id=linked and job_status='draft';
      end if;
      insert into public.servsync_saved_job_progress(draft_id,job_id,closed_at,last_actor,last_request,last_action)
        values(origin.id,linked,case when p_action='close_plan' then clock_timestamp() end,actor,p_revision,p_action)
        on conflict(draft_id) do update set revision=gen_random_uuid(),closed_at=excluded.closed_at,
          job_id=excluded.job_id,last_actor=excluded.last_actor,last_request=excluded.last_request,last_action=excluded.last_action;
    end if;
  elsif p_action in ('close','reopen') then
    if not can_change then raise insufficient_privilege; end if;
    -- Lock the immutable origin and validate both ends again after any wait.
    perform 1 from public.contractor_work_drafts d join public.invoices i
      on i.id=d.launched_invoice_id and i.contractor_id=d.contractor_id
      where d.contractor_id=p_contractor_id and d.id=p_draft_id and d.status='consumed'
        and d.launched_output_type='invoice' and i.id=p_invoice_id and i.id=d.launched_invoice_id_snapshot
        and i.job_id is null and i.estimate_id is null
      for update of d,i;
    if not found then raise insufficient_privilege; end if;
    select * into prior from public.servsync_direct_job_status where draft_id=p_draft_id;
    if (found and prior.invoice_id is distinct from p_invoice_id)
       or prior.revision is distinct from p_revision then
      raise exception 'Job changed. Refresh its status.' using errcode='PT409';
    end if;
    if (prior.closed_at is not null) <> (p_action='close') then
      insert into public.servsync_direct_job_status(draft_id,invoice_id,closed_at)
        values(p_draft_id,p_invoice_id,case when p_action='close' then clock_timestamp() end)
        on conflict(draft_id) do update set closed_at=excluded.closed_at, revision=gen_random_uuid();
    end if;
  elsif p_action is distinct from 'list' then
    raise invalid_parameter_value;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'draft',d.id,'invoice',i.id,'revision',s.revision,'closed',s.closed_at is not null
  )), '[]'::jsonb) into result
  from public.contractor_work_drafts d
  join public.invoices i on i.id=d.launched_invoice_id and i.contractor_id=d.contractor_id
  left join public.servsync_direct_job_status s on s.draft_id=d.id and s.invoice_id=i.id
  where d.contractor_id=p_contractor_id and d.status='consumed' and d.launched_output_type='invoice'
    and i.id=d.launched_invoice_id_snapshot and i.job_id is null and i.estimate_id is null;
  select coalesce(jsonb_agg(jsonb_build_object(
    'draft',d.id,'job',s.job_id,'updated',d.updated_at,'closed',s.closed_at is not null,
    'revision',md5(d.id::text||':'||extract(epoch from d.updated_at)::text||':'||coalesce(s.revision::text,''))::uuid
  )), '[]'::jsonb) into plans
  from public.contractor_work_drafts d left join public.servsync_saved_job_progress s on s.draft_id=d.id
  where d.contractor_id=p_contractor_id and d.work_format='standard' and d.legacy_inspection_id is null
    and d.service_request_id is null and d.launched_estimate_id_snapshot is null and d.launched_invoice_id_snapshot is null
    and ((d.status='active' and d.intended_output is null and d.launched_output_type is null and d.launched_job_id_snapshot is null)
      or (d.status='consumed' and d.launched_output_type='job' and s.job_id=d.launched_job_id and s.job_id=d.launched_job_id_snapshot));
  return jsonb_build_object('can_change',can_change,'jobs',result,'plans',plans);
end  $$;
commit;
