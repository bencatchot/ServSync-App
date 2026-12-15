-- Candidate only. Requires existing workflow_activity_events and the estimate
-- and billing manager helpers. No changes to send, billing, enrollment or RLS
-- on existing tables. Absence of a real send event is never backfilled.
begin;
create table public.servsync_job_portal_activity (
  send_event_id uuid primary key references public.workflow_activity_events(id) on delete cascade,
  delivered_at timestamptz not null,
  opened_at timestamptz check (opened_at >= delivered_at)
);
alter table public.servsync_job_portal_activity enable row level security;
revoke all on public.servsync_job_portal_activity from public, anon, authenticated, service_role;

-- First verified portal render is conservative delivery evidence. A deliberate
-- detail open can acknowledge both events. Never take actor or time from JS.
create function public.servsync_job_portal_event(p_kind text,p_id uuid,p_version timestamptz,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  e public.workflow_activity_events;
  t timestamptz;
  seen public.servsync_job_portal_activity;
begin
  if actor is null or p_version is null or p_kind not in ('estimate','invoice') then return null; end if;
  select a.* into e from public.workflow_activity_events a
   where a.context_type=p_kind and a.event_type=p_kind||'_sent' and a.homeowner_user_id is not null
     and ((p_kind='estimate' and a.estimate_id=p_id) or (p_kind='invoice' and a.invoice_id=p_id))
   order by a.created_at desc,a.id desc limit 1;
  if not found then return null; end if;
  if p_kind='estimate' then
    perform 1 from public.estimates d where d.id=p_id and d.contractor_id=e.contractor_id
      and d.homeowner_user_id=e.homeowner_user_id and d.local_contact_id is null and d.updated_at=p_version
      and d.status::text in ('sent','accepted','declined','expired');
  else
    perform 1 from public.invoices d where d.id=p_id and d.contractor_id=e.contractor_id
      and d.homeowner_user_id=e.homeowner_user_id and d.local_contact_id is null and d.updated_at=p_version
      and d.status::text in ('sent','viewed','overdue','partially_paid','paid');
  end if;
  if not found then return null; end if;
  if p_action='status' and public.current_user_can_manage_contractor_estimates(e.contractor_id) is true
     and (p_kind='estimate' or public.current_user_can_manage_contractor_billing(e.contractor_id) is true) then
    select * into seen from public.servsync_job_portal_activity where send_event_id=e.id;
    return jsonb_build_object('kind',p_kind,'id',p_id,'sent_at',e.created_at,
      'delivered_at',seen.delivered_at,'opened_at',seen.opened_at);
  end if;
  if actor=e.homeowner_user_id and p_action in ('delivered','opened')
     and exists(select 1 from public.profiles p where p.id=actor and p.role='homeowner')
     and exists(select 1 from public.homeowner_contractor_connections c
       where c.contractor_id=e.contractor_id and c.homeowner_user_id=actor and c.status='active') then
    t := clock_timestamp();
    insert into public.servsync_job_portal_activity as existing(send_event_id,delivered_at,opened_at)
      values(e.id,t,case when p_action='opened' then t end)
      on conflict(send_event_id) do update
        set opened_at=greatest(existing.delivered_at,excluded.opened_at)
        where existing.opened_at is null and excluded.opened_at is not null;
  end if;
  return null;
end $$;
revoke all on function public.servsync_job_portal_event(text,uuid,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.servsync_job_portal_event(text,uuid,timestamptz,text) to authenticated;
commit;
