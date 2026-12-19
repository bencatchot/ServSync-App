-- Run only in a fresh disposable local cluster. Reuse real plan SQL and pre-existing fixtures.
\ir planned-travel.sql
create temporary table prior_plans as select * from servsync_expense_private.owner_job_plans;
\ir ../../docs/migration-review/servsync-owner-travel-only.sql
do $$begin
  assert not exists(table prior_plans except table servsync_expense_private.owner_job_plans);
  assert not exists(table servsync_expense_private.owner_job_plans except table prior_plans);
  assert exists(select from pg_proc p join before_acl a using(proacl,proowner) where proname='servsync_owner_job_plan');
  assert not has_table_privilege('authenticated','servsync_expense_private.owner_job_plans','SELECT,INSERT,UPDATE,DELETE');
  assert (select relrowsecurity and relforcerowsecurity from pg_class where oid='servsync_expense_private.owner_job_plans'::regclass);
end$$;
insert into public.contractor_work_drafts select '00000000-0000-4000-8000-000000000005',id,'active',null,null,null from contractor_profiles;
set role authenticated;
do $$
declare
 d uuid:='00000000-0000-4000-8000-000000000005';
 t jsonb:='{"mode":"total","miles":3000,"rateMills":500}';
 a text:='save_mileage:'||t::text;
 x jsonb;
begin
  assert servsync_owner_job_plan('draft',d,'read')->>'travel_only_supported'='true';
  assert servsync_owner_job_plan('draft',d,a,null,null,null,null)->>'kind'='invalid';
  assert servsync_owner_job_plan('draft',d,a,null,null,null,-1)->>'kind'='invalid';
  assert servsync_owner_job_plan('draft',d,'save_mileage:null',null,null,null,0)->>'kind'='invalid';
  assert servsync_owner_job_plan('draft',d,a,null,0,null,0)->>'kind'='invalid';
  assert servsync_owner_job_plan('draft',d,'save',null,null,null,0)->>'kind'='invalid';
  set local mock.enabled='false';
  assert servsync_owner_job_plan('draft',d,a,null,null,null,0)->>'kind'='unavailable';
  set local mock.enabled='true';
  set local mock.uid='00000000-0000-4000-8000-000000000002';
  assert servsync_owner_job_plan('draft',d,a,null,null,null,0)->>'kind'='unavailable';
  set local mock.uid='00000000-0000-4000-8000-000000000001';
  x:=servsync_owner_job_plan('draft',d,a,null,null,null,0);
  assert x->>'revision'='1' and x->'travel'=t and x->'materials_cents'='null'::jsonb
    and x->'labor_rate_cents'='null'::jsonb and x->'labor_hours_hundredths'='null'::jsonb;
  assert servsync_owner_job_plan('draft',d,'read')=x;
  assert servsync_owner_job_plan('draft',d,a,null,null,null,0)=x;
  assert servsync_owner_job_plan('draft',d,'save_mileage:null',null,null,null,0)->>'kind'='conflict';
  set local mock.uid='00000000-0000-4000-8000-000000000002';
  assert servsync_owner_job_plan('draft',d,'read')->>'kind'='unavailable';
  set local mock.uid='00000000-0000-4000-8000-000000000001';
  assert servsync_owner_job_plan('draft',d,'save_mileage:null',null,null,null,1)->>'revision'='2';
  assert servsync_owner_job_plan('draft',d,a,null,null,null,2)->>'revision'='3';
  x:=servsync_owner_job_plan('draft',d,'save',0,0,0,3);
  assert x->'travel'=t and x->>'revision'='4' and x->>'materials_cents'='0';
  assert servsync_owner_job_plan('draft',d,a,null,null,null,4)->>'kind'='invalid';
  assert servsync_owner_job_plan('draft',d,'read')=x;
end$$;
reset role;
do $$begin
 assert (select count(*)=3 from servsync_expense_private.owner_job_plans);
 assert not exists(select from invoices);
end$$;
