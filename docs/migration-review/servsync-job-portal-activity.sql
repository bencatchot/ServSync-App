-- Review candidate only. No retroactive events. Applied after estimate and invoice authority.
begin;
create table public.servsync_job_portal_activity (
  kind text not null check(kind in ('estimate','invoice')),
  document_id uuid not null,
  estimate_id uuid references public.estimates(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete cascade,
  recipient uuid not null references public.profiles(id) on delete cascade,
  contractor uuid not null references public.contractor_profiles(id) on delete cascade,
  sent_at timestamptz not null default clock_timestamp(),
  delivered_at timestamptz,
  opened_at timestamptz,
  primary key(kind,document_id),
  check ((kind='estimate' and estimate_id is not null and estimate_id=document_id and invoice_id is null)
      or (kind='invoice' and invoice_id is not null and invoice_id=document_id and estimate_id is null))
);
alter table public.servsync_job_portal_activity enable row level security;
revoke all on public.servsync_job_portal_activity from public, anon, authenticated, service_role;

-- Only a real transition records a send. A new revision starts a fresh observation interval.
create function public.servsync_job_portal_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text := tg_argv[0];
begin
  if new.homeowner_user_id is distinct from old.homeowner_user_id
     or new.contractor_id is distinct from old.contractor_id or new.local_contact_id is not null
     or new.status::text in ('draft','revised') then
    delete from public.servsync_job_portal_activity where kind=k and document_id=new.id;
    return new;
  end if;
  if new.status::text='sent' and old.status::text in ('draft','revised')
     and new.homeowner_user_id is not null
     and exists(select 1 from public.homeowner_contractor_connections c
       where c.homeowner_user_id=new.homeowner_user_id and c.contractor_id=new.contractor_id and c.status='active')
     and exists(select 1 from public.profiles p where p.id=new.homeowner_user_id and p.role='homeowner') then
    insert into public.servsync_job_portal_activity(kind,document_id,estimate_id,invoice_id,recipient,contractor)
    values(k,new.id,case when k='estimate' then new.id end,case when k='invoice' then new.id end,
      new.homeowner_user_id,new.contractor_id)
    on conflict(kind,document_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.servsync_job_portal_transition() from public,anon,authenticated,service_role;
create trigger servsync_estimate_portal_event after update of status,homeowner_user_id,contractor_id,local_contact_id
  on public.estimates for each row execute function public.servsync_job_portal_transition('estimate');
create trigger servsync_invoice_portal_event after update of status,homeowner_user_id,contractor_id,local_contact_id
  on public.invoices for each row execute function public.servsync_job_portal_transition('invoice');

-- Deliberately require an authenticated recipient acknowledgement before reporting
-- availability. Timestamp is first verified portal render, not an email tracking pixel.
create function public.servsync_job_portal_event(p_kind text,p_id uuid,p_version timestamptz,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  e public.servsync_job_portal_activity;
  t timestamptz;
begin
  if actor is null or p_version is null then return null; end if;
  select a.* into e from public.servsync_job_portal_activity a
   where a.kind=p_kind and a.document_id=p_id and
    (exists(select 1 from public.estimates d where d.id=a.estimate_id and d.contractor_id=a.contractor
      and d.homeowner_user_id=a.recipient and d.local_contact_id is null and d.updated_at=p_version
      and d.status::text in ('sent','accepted','declined','expired'))
    or exists(select 1 from public.invoices d where d.id=a.invoice_id and d.contractor_id=a.contractor
      and d.homeowner_user_id=a.recipient and d.local_contact_id is null and d.updated_at=p_version
      and d.status::text in ('sent','viewed','overdue','partially_paid','paid')));
  if not found then return null; end if;
  if p_action='status' and public.current_user_can_manage_contractor_estimates(e.contractor) is true
     and (p_kind='estimate' or public.current_user_can_manage_contractor_billing(e.contractor) is true) then
    return jsonb_build_object('kind',p_kind,'id',p_id,'sent_at',e.sent_at,'delivered_at',e.delivered_at,'opened_at',e.opened_at);
  end if;
  if actor=e.recipient and p_action in ('delivered','opened')
     and exists(select 1 from public.profiles p where p.id=actor and p.role='homeowner')
     and exists(select 1 from public.homeowner_contractor_connections c
       where c.contractor_id=e.contractor and c.homeowner_user_id=actor and c.status='active') then
    t := clock_timestamp();
    update public.servsync_job_portal_activity
       set delivered_at=coalesce(delivered_at,t),
           opened_at=case when p_action='opened' then coalesce(opened_at,t) else opened_at end
     where kind=p_kind and document_id=p_id and recipient=actor and sent_at=e.sent_at
       and (delivered_at is null or (p_action='opened' and opened_at is null));
  end if;
  return null;
end $$;
revoke all on function public.servsync_job_portal_event(text,uuid,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.servsync_job_portal_event(text,uuid,timestamptz,text) to authenticated;
commit;
