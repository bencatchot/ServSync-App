-- Disposable local Postgres only. Real pgcrypto and owner plan. Minimal Vault interface stub.
\ir planned-travel.sql
create schema extensions;
create extension pgcrypto with schema extensions;
create schema vault;
create table vault.secrets(id uuid primary key default gen_random_uuid(),secret text);
create view vault.decrypted_secrets as select id,secret decrypted_secret from vault.secrets;
create function vault.create_secret(text,text default null,text default null,uuid default null)
  returns uuid language sql as $$insert into vault.secrets(secret) values($1) returning id$$;
\ir ../../docs/migration-review/servsync-owner-travel-defaults.sql
create temporary table snapshots as select * from servsync_expense_private.owner_job_plans;
do $$begin
  assert not has_function_privilege('anon','public.servsync_owner_travel_defaults(text,uuid,text,integer,text,integer)','execute');
  assert not has_table_privilege('authenticated','servsync_expense_private.owner_travel_defaults','SELECT,INSERT,UPDATE,DELETE');
end$$;
set role authenticated;
do $$
declare
  a uuid:='00000000-0000-4000-8000-000000000003';
  b uuid:='00000000-0000-4000-8000-000000000004';
  r jsonb;
begin
  assert servsync_owner_travel_defaults('draft',a,'read')->>'revision'='0';
  assert servsync_owner_travel_defaults('draft',a,'save',0,'Short',-1)->>'kind'='invalid';
  r:=servsync_owner_travel_defaults('draft',a,'save',0,'Synthetic base',0);
  assert r->>'revision'='1' and r->>'rateMills'='0';
  assert current_setting('response.headers') like '%no-store%';
  assert servsync_owner_travel_defaults('draft',b,'read')=r;
  assert servsync_owner_travel_defaults('draft',a,'save',0,'Synthetic base',0)=r;
  assert servsync_owner_travel_defaults('draft',a,'save',0,'Stale base',900)->>'kind'='conflict';
  assert servsync_owner_travel_defaults('draft',a,'save',1,'Edited base',560)->>'revision'='2';
  assert servsync_owner_travel_defaults('draft',b,'clear',1)->>'kind'='conflict';
  perform set_config('mock.enabled','false',true);
  assert servsync_owner_travel_defaults('draft',b,'read')->>'kind'='unavailable';
  perform set_config('mock.enabled','true',true);
  perform set_config('mock.uid','00000000-0000-4000-8000-000000000002',true);
  assert servsync_owner_travel_defaults('draft',a,'read')->>'kind'='unavailable';
  assert servsync_owner_travel_defaults('draft',b,'clear',2)->>'kind'='unavailable';
end$$;
reset role;
do $$begin
 assert (select count(*)=1 and bool_and(position(convert_to('Edited base','UTF8') in encrypted_base)=0) from servsync_expense_private.owner_travel_defaults);
 assert (select count(*)=1 and bool_and(secret not like '%base%') from vault.secrets);
end$$;
begin;
update public.contractor_profiles set owner_user_id='00000000-0000-4000-8000-000000000002';
set local mock.uid='00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$begin
 assert servsync_owner_travel_defaults('draft','00000000-0000-4000-8000-000000000003','read')->>'revision'='0';
end$$;
rollback;
begin;
delete from profiles where id='00000000-0000-4000-8000-000000000001';
do $$begin assert not exists(select from vault.secrets);end$$;
rollback;
-- Operator fallback leaves ciphertext and historic job plans untouched.
begin;
revoke execute on function public.servsync_owner_travel_defaults(text,uuid,text,integer,text,integer) from authenticated;
do $$begin
 assert not has_function_privilege('authenticated','public.servsync_owner_travel_defaults(text,uuid,text,integer,text,integer)','execute');
 assert has_function_privilege('authenticated','public.servsync_owner_job_plan(text,uuid,text,integer,integer,integer,integer)','execute');
end$$;
rollback;
set role authenticated;
do $$
declare d uuid:='00000000-0000-4000-8000-000000000003';
begin
 assert servsync_owner_travel_defaults('draft',d,'read')->>'base'='Edited base';
 assert servsync_owner_travel_defaults('draft',d,'clear',2)->>'revision'='3';
 assert servsync_owner_travel_defaults('draft',d,'read')->'base'='null'::jsonb;
 assert servsync_owner_travel_defaults('draft',d,'save',0,'Stale base',500)->>'kind'='conflict';
end$$;
reset role;
do $$begin
 assert not exists(select from vault.secrets);
 assert not exists(select from servsync_expense_private.owner_travel_defaults where encrypted_base is not null or rate_mills is not null);
 assert not exists(table snapshots except table servsync_expense_private.owner_job_plans);
 assert not exists(table servsync_expense_private.owner_job_plans except table snapshots);
end$$;

-- Two new jobs consume separate default revisions. The client snapshots only
-- numeric mileage and rate, and subsequent default changes leave both intact.
begin;
insert into public.contractor_work_drafts
  select u.id,c.id,'active',null,null,null from contractor_profiles c
  cross join (values('00000000-0000-4000-8000-000000000005'::uuid),
                    ('00000000-0000-4000-8000-000000000006'::uuid)) u(id);
set local role authenticated;
do $$
declare
  a uuid:='00000000-0000-4000-8000-000000000005';
  b uuid:='00000000-0000-4000-8000-000000000006';
  snap_a jsonb;
  snap_b jsonb;
  settings jsonb;
begin
  settings:=servsync_owner_travel_defaults('draft',a,'save',3,'Fictional start A',500);
  assert settings->>'revision'='4';
  snap_a:=servsync_owner_job_plan('draft',a,'save_mileage:'||
    jsonb_build_object('mode','total','miles',3000,'rateMills',settings->'rateMills')::text,4000,100,3000,0);
  assert snap_a->'travel'->>'rateMills'='500';
  settings:=servsync_owner_travel_defaults('draft',a,'save',4,'Fictional start B',740);
  assert settings=servsync_owner_travel_defaults('draft',b,'read');
  snap_b:=servsync_owner_job_plan('draft',b,'save_mileage:'||
    jsonb_build_object('mode','total','miles',1500,'rateMills',settings->'rateMills')::text,4000,100,3000,0);
  assert snap_b->'travel'->>'rateMills'='740';
  assert servsync_owner_travel_defaults('draft',b,'clear',5)->>'revision'='6';
  assert servsync_owner_job_plan('draft',a,'read')=snap_a;
  assert servsync_owner_job_plan('draft',b,'read')=snap_b;
  assert (snap_a::text||snap_b::text) not like '%Fictional%';
end$$;
rollback;
