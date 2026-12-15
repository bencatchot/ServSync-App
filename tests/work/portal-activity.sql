-- Only run in an empty, disposable local cluster. No hosted data or platform roles.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select current_setting('mock.uid',true)::uuid $$;
create table public.profiles(id uuid primary key,role text);
create table public.contractor_profiles(id uuid primary key,owner_user_id uuid);
create table public.homeowner_contractor_connections(contractor_id uuid,homeowner_user_id uuid,status text);
create table public.estimates(id uuid primary key, contractor_id uuid, homeowner_user_id uuid, local_contact_id uuid, status text,updated_at timestamptz);
create table public.workflow_activity_events(id uuid primary key,context_type text,event_type text,
  contractor_id uuid,homeowner_user_id uuid,estimate_id uuid,invoice_id uuid,created_at timestamptz);
create table public.invoices(like public.estimates including all);
create function public.current_user_can_manage_contractor_estimates(cid uuid) returns boolean language sql as $$
 select exists(select from public.contractor_profiles where id=cid and owner_user_id=auth.uid()) $$;
create function public.current_user_can_manage_contractor_billing(cid uuid) returns boolean language sql as $$
 select public.current_user_can_manage_contractor_estimates(cid) $$;
\ir ../../docs/migration-review/servsync-job-portal-activity.sql
do $$
declare
 company uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); recipient uuid:=gen_random_uuid();
 doc uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); version timestamptz:=now();
 k text; event_id uuid; a jsonb; first_open timestamptz;
begin
 insert into public.profiles values (manager,'contractor'),(recipient,'homeowner'),(other,'homeowner');
 insert into public.contractor_profiles values(company,manager);
 insert into public.homeowner_contractor_connections values(company,recipient,'active');
 assert not has_table_privilege('authenticated','public.servsync_job_portal_activity','SELECT');
 assert not has_table_privilege('authenticated','public.servsync_job_portal_activity','UPDATE');
 assert not has_function_privilege('anon','public.servsync_job_portal_event(text,uuid,timestamptz,text)','EXECUTE');
 foreach k in array array['estimate','invoice'] loop
  execute format('insert into public.%I values ($1,$2,$3,null,''draft'',$4)', k||'s') using doc,company,recipient,version;
  perform set_config('mock.uid',manager::text,true);
  assert public.servsync_job_portal_event(k,doc,version,'status') is null;
  execute format('update public.%I set status=''sent''',k||'s');
  assert public.servsync_job_portal_event(k,doc,version,'status') is null;
  event_id:=gen_random_uuid();
  insert into public.workflow_activity_events values(event_id,k,k||'_sent',company,recipient,
    case when k='estimate' then doc end,case when k='invoice' then doc end,version);
  if k='invoice' then
    update public.invoices set status='paid';
  end if;
  perform public.servsync_job_portal_event(k,doc,version,'opened');
  perform set_config('mock.uid',other::text,true);
  assert public.servsync_job_portal_event(k,doc,version,'status') is null;
  perform public.servsync_job_portal_event(k,doc,version,'opened');
  perform set_config('mock.uid',recipient::text,true);
  perform public.servsync_job_portal_event(k,doc,version-interval '1 day','opened');
  perform public.servsync_job_portal_event(k,gen_random_uuid(),version,'opened');
  assert not exists(select 1 from public.servsync_job_portal_activity where send_event_id=event_id);
  perform public.servsync_job_portal_event(k,doc,version,'delivered');
  assert (select delivered_at is not null and opened_at is null from public.servsync_job_portal_activity where send_event_id=event_id);
  update public.homeowner_contractor_connections set status='inactive';
  perform public.servsync_job_portal_event(k,doc,version,'opened');
  assert (select opened_at is null from public.servsync_job_portal_activity where send_event_id=event_id);
  update public.homeowner_contractor_connections set status='active';
  perform public.servsync_job_portal_event(k,doc,version,'opened');
  select opened_at into first_open from public.servsync_job_portal_activity where send_event_id=event_id;
  perform public.servsync_job_portal_event(k,doc,version,'opened');
  perform set_config('mock.uid',manager::text,true);
  a:=public.servsync_job_portal_event(k,doc,version,'status');
  assert (a->>'opened_at')::timestamptz=first_open and first_open>=(a->>'delivered_at')::timestamptz
    and (a->>'delivered_at')::timestamptz>=(a->>'sent_at')::timestamptz;
  execute format('update public.%I set updated_at=$1,status=$2',k||'s') using version+interval '1 second',
    case when k='estimate' then 'accepted' else 'paid' end;
  a:=public.servsync_job_portal_event(k,doc,version+interval '1 second','status');
  assert (a->>'sent_at')::timestamptz=version and (a->>'opened_at')::timestamptz=first_open;
  raise notice '% role, version, receipt and replay checks passed',k;
 end loop;
 assert (select count(*)=2 from public.servsync_job_portal_activity);
 insert into public.workflow_activity_events values(gen_random_uuid(),'estimate','estimate_sent',company,recipient,doc,null,version+interval '1 second');
 update public.estimates set status='sent';
 a:=public.servsync_job_portal_event('estimate',doc,version+interval '1 second','status');
 assert a is not null and a->>'opened_at' is null;
 update public.invoices set homeowner_user_id=null,local_contact_id=other;
 assert public.servsync_job_portal_event('invoice',doc,version+interval '1 second','status') is null;
end $$;
