-- Disposable, empty local PostgreSQL only. No hosted fixtures or roles.
\set ON_ERROR_STOP on
set statement_timeout='5s';
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$select current_setting('mock.uid')::uuid$$;
create table public.contractor_profiles(id uuid primary key,owner_user_id uuid);
create table public.contractor_work_drafts(id uuid primary key,contractor_id uuid,status text,
  launched_output_type text, launched_invoice_id uuid,launched_invoice_id_snapshot uuid);
create table public.invoices(id uuid primary key,contractor_id uuid,job_id uuid,estimate_id uuid,status text);
create table public.test_expenses(plan uuid, cents integer);
create function public.current_user_can_access_contractor(cid uuid) returns boolean language sql as $$
 select exists(select from public.contractor_profiles where id=cid and owner_user_id=auth.uid())
   or current_setting('mock.office',true)='yes' $$;
create function public.servsync_private_can_create_work_draft_invoice(cid uuid) returns boolean language sql as $$
 select public.current_user_can_access_contractor(cid) $$;
create function public.current_user_can_write_contractor_jobs(cid uuid) returns boolean language sql as $$
 select public.current_user_can_access_contractor(cid) $$;
\ir ../../docs/migration-review/servsync-direct-job-status.sql
do $$
declare
 company uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid();
 doc uuid:=gen_random_uuid(); plan uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 version uuid; result jsonb;
begin
 insert into public.contractor_profiles values(company,manager),(other,seller);
 insert into public.contractor_work_drafts values(plan,company,'consumed','invoice',doc,doc);
 insert into public.invoices values(doc,company,null,null,'sent');
 insert into public.test_expenses values(plan,1234);
 assert not has_table_privilege('authenticated','public.servsync_direct_job_status','SELECT,INSERT,UPDATE,DELETE');
 assert not has_function_privilege('anon','public.servsync_direct_job_states(uuid,text,uuid,uuid,uuid)','EXECUTE');
 perform set_config('mock.uid',seller::text,true);
 begin
   perform public.servsync_direct_job_states(company);
   assert false;
 exception when insufficient_privilege then null; end;
 perform set_config('mock.office','yes',true);
 assert public.servsync_direct_job_states(company)->>'can_change'='false';
 begin
   perform public.servsync_direct_job_states(company,'close',plan,doc);
   assert false;
 exception when insufficient_privilege then null; end;
 perform set_config('mock.office','no',true);
 perform set_config('mock.uid',manager::text,true);
 assert public.servsync_direct_job_states(company)#>>'{jobs,0,closed}'='false';
 update public.invoices set status='paid' where id=doc;
 assert public.servsync_direct_job_states(company)#>>'{jobs,0,closed}'='false';
 begin
   perform public.servsync_direct_job_states(company,'close',plan,other);
   assert false;
 exception when insufficient_privilege then null; end;
 update public.invoices set job_id=other where id=doc;
 assert public.servsync_direct_job_states(company)->'jobs'='[]'::jsonb;
 begin
   perform public.servsync_direct_job_states(company,'close',plan,doc);
   assert false;
 exception when insufficient_privilege then null; end;
 update public.invoices set job_id=null where id=doc;
 result:=public.servsync_direct_job_states(company,'close',plan,doc);
 assert result#>>'{jobs,0,closed}'='true';
 version:=(result#>>'{jobs,0,revision}')::uuid;
 assert public.servsync_direct_job_states(company)=result;
 assert public.servsync_direct_job_states(company,'close',plan,doc,version)=result;
 assert public.servsync_direct_job_states(company,'reopen',plan,doc,version)#>>'{jobs,0,closed}'='false';
 begin
   perform public.servsync_direct_job_states(company,'close',plan,doc,null);
   assert false;
 exception when sqlstate 'PT409' then null; end;
 -- A stale request must return one conflict, even for the current state.
 result:=public.servsync_direct_job_states(company);
 begin
   perform public.servsync_direct_job_states(company,'reopen',plan,doc,null);
   assert false;
 exception when sqlstate 'PT409' then null; end;
 assert public.servsync_direct_job_states(company)=result;
 assert (select count(*)=1 and bool_and(closed_at is null) from public.servsync_direct_job_status);
 assert (select count(*)=1 and sum(cents)=1234 from public.test_expenses where test_expenses.plan=(select id from public.contractor_work_drafts));
 assert (select status='paid' from public.invoices where id=doc);
end $$;
