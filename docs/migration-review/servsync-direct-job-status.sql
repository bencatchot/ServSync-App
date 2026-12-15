-- Review candidate only. A consumed direct-invoice plan remains the work identity.
-- No changes to invoices, planning records, expenses, sends or portal observations.
begin;
create table public.servsync_direct_job_status (
  draft_id uuid primary key references public.contractor_work_drafts(id) on delete cascade,
  invoice_id uuid unique not null references public.invoices(id) on delete cascade,
  closed_at timestamptz,
  revision uuid not null default gen_random_uuid()
);
alter table public.servsync_direct_job_status enable row level security;
revoke all on public.servsync_direct_job_status from public, anon, authenticated, service_role;

-- Read only within existing contractor planning and billing scope. The owner
-- must explicitly close/reopen, using the last observed revision. A replay
-- cannot flip a more recent decision. Null revision means never changed.
create function public.servsync_direct_job_states(
  p_contractor_id uuid, p_action text default 'list', p_draft_id uuid default null,
  p_invoice_id uuid default null, p_revision uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  can_change boolean;
  prior public.servsync_direct_job_status;
  result jsonb;
begin
  if actor is null or public.current_user_can_access_contractor(p_contractor_id) is not true
    or public.servsync_private_can_create_work_draft_invoice(p_contractor_id) is not true then
    raise insufficient_privilege;
  end if;
  can_change := public.current_user_can_write_contractor_jobs(p_contractor_id) is true
    and exists(select 1 from public.contractor_profiles where id=p_contractor_id and owner_user_id=actor);
  if p_action in ('close','reopen') then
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
  return jsonb_build_object('can_change',can_change,'jobs',result);
end $$;
revoke all on function public.servsync_direct_job_states(uuid,text,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.servsync_direct_job_states(uuid,text,uuid,uuid,uuid) to authenticated;
commit;
