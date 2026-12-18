-- Empty local disposable cluster only. Stubbed auth and work scope, actual plan SQL.
create role authenticated;
create role anon;
create role service_role;
create schema auth;
create schema servsync_expense_private;
create function auth.uid() returns uuid language sql as $$select current_setting('mock.uid')::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
create table public.profiles(id uuid primary key,role text);
create table public.contractor_profiles(id uuid primary key,owner_user_id uuid,account_status text);
create table public.contractor_work_drafts(id uuid, contractor_id uuid,status text,launched_output_type text,
 launched_invoice_id uuid,launched_invoice_id_snapshot uuid);
create table public.invoices(id uuid,contractor_id uuid,job_id uuid,estimate_id uuid);
insert into public.profiles values ('00000000-0000-4000-8000-000000000001','contractor'),
 ('00000000-0000-4000-8000-000000000002','contractor');
insert into public.contractor_profiles select gen_random_uuid(),id,'active' from profiles where id='00000000-0000-4000-8000-000000000001';
insert into public.contractor_work_drafts select '00000000-0000-4000-8000-000000000003',id,'active',null,null,null from contractor_profiles;
create function servsync_expense_private.enrolled(uuid,boolean) returns boolean language sql as $$select current_setting('mock.enabled')::boolean$$;
create function servsync_expense_private.work_scope(text,uuid)
returns table(contractor_id uuid,manager boolean,draft_ids uuid[],estimate_id uuid,job_id uuid)
language sql as $$select contractor_id,true,array[id],null::uuid,null::uuid from public.contractor_work_drafts where id=$2 and $1='draft'$$;
\ir ../../servsync-owner-job-plan.sql
set mock.uid='00000000-0000-4000-8000-000000000001';
set mock.enabled='true';
create temporary table before_acl as select proacl,proowner from pg_proc where proname='servsync_owner_job_plan';
set role authenticated;
do $$begin
  assert public.servsync_owner_job_plan('draft','00000000-0000-4000-8000-000000000003','save',4000,100,3000,0)->>'revision'='1';
end$$;
reset role;
\ir ../../docs/migration-review/servsync-owner-planned-travel.sql
do $$begin
  assert exists(select from pg_proc p join before_acl a using(proacl,proowner) where proname='servsync_owner_job_plan');
  assert not has_table_privilege('authenticated','servsync_expense_private.owner_job_plans','SELECT,INSERT,UPDATE,DELETE');
  assert (select relrowsecurity and relforcerowsecurity from pg_class where oid='servsync_expense_private.owner_job_plans'::regclass);
end$$;
set role authenticated;
do $$
declare
  d uuid:='00000000-0000-4000-8000-000000000003';
  travel jsonb:='{"mode":"trips","miles":1200,"visits":2,"rateMills":500,"store":"detour","storeMiles":600,"stops":1}';
  action text:='save_mileage:'||travel::text;
  x jsonb;
begin
  x:=servsync_owner_job_plan('draft',d,'read');
  assert x->'travel'='null'::jsonb and x->>'materials_cents'='4000' and x->>'revision'='1';
  assert servsync_owner_job_plan('draft',d,action,4000,100,3000,1)->>'revision'='2';
  assert servsync_owner_job_plan('draft',d,action,4000,100,3000,1)->>'revision'='2';
  assert servsync_owner_job_plan('draft',d,'read')->'travel'=travel;
  assert servsync_owner_job_plan('draft',d,'save_mileage:null',4000,100,3000,1)->>'kind'='conflict';
  assert servsync_owner_job_plan('draft',d,'save',4100,100,3000,2)->'travel'=travel;
  assert servsync_owner_job_plan('draft',d,action,4000,100,3000,2)->>'kind'='conflict';
  foreach x in array array[travel||'{"stops":3}',travel||'{"address":"fictional"}',travel||'{"visits":0}',
    travel||'{"rateMills":-1}',travel||'{"storeMiles":1.5}',travel||'{"miles":99999999}'] loop
    assert servsync_owner_job_plan('draft',d,'save_mileage:'||x::text,4100,100,3000,3)->>'kind'='invalid';
  end loop;
  assert servsync_owner_job_plan('draft',d,'save_mileage:broken',4100,100,3000,3)->>'kind'='invalid';
  assert servsync_owner_job_plan('draft',d,'save_mileage:{"mode":"total","miles":0,"rateMills":0}',4100,100,3000,3)->'travel'->>'miles'='0';
  assert servsync_owner_job_plan('draft',d,'save_mileage:null',4100,100,3000,4)->'travel'='null'::jsonb;
  perform set_config('mock.enabled','false',true);
  assert servsync_owner_job_plan('draft',d,'read')->>'kind'='unavailable';
  perform set_config('mock.enabled','true',true);
  perform set_config('mock.uid','00000000-0000-4000-8000-000000000002',true);
  assert servsync_owner_job_plan('draft',d,'read')->>'kind'='unavailable';
  assert servsync_owner_job_plan('draft',d,action,4000,100,3000,5)->>'kind'='unavailable';
end$$;
reset role;
select count(*)=1 and max(revision)=5 as one_plan_five_revisions from servsync_expense_private.owner_job_plans;

-- A new draft uses the supported empty reply. No document or expenditure exists.
insert into public.contractor_work_drafts select '00000000-0000-4000-8000-000000000004',id,'active',null,null,null from contractor_profiles;
set role authenticated;
do $$
declare
  d uuid:='00000000-0000-4000-8000-000000000004';
  t jsonb:='{"mode":"total","miles":3000,"rateMills":500}';
  x jsonb;
begin
  assert servsync_owner_job_plan('draft',d,'read')='{"kind":"empty","travel":null}'::jsonb;
  x:=servsync_owner_job_plan('draft',d,'save_mileage:'||t::text,4000,100,3000,0);
  assert x->'travel'=t and x->>'revision'='1';
  assert servsync_owner_job_plan('draft',d,'read')=x;
  assert servsync_owner_job_plan('draft',d,'save_mileage:'||t::text,4000,100,3000,0)=x;
end$$;
reset role;
do $$begin
  assert (select count(*)=2 from servsync_expense_private.owner_job_plans);
  assert not exists(select from invoices);
end$$;
