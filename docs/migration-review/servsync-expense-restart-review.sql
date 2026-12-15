-- Standalone after servsync-expense-enrollment-lifecycle.sql. Installation pauses
-- this feature only. No automatic review, authorization, or enrollment changes.
begin;
set local lock_timeout='4s';
do $guard$
begin
 if pg_is_in_recovery() or current_user <> 'postgres' or
   (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    join (values
     ('public.servsync_job_expense_receipt','b5559a2ec75c4f08225d722cfd6ca0d5'),
     ('public.servsync_job_expense_submit','5ccf27195fe754f7323f2d3dc2426d28'),
     ('public.servsync_job_expense_techs','5e2750483b7c2c00ca351e2ce81d215b'),
     ('public.servsync_job_expense_view','1ccba837b1c10898b046f87e3b6fa5a7'),
     ('public.servsync_job_expense_void','c0b5ebbc0e43c5293fc7bc981cbfa5f0'),
     ('public.servsync_set_job_expense_tech','b88dc7547c83dd256015c8d34919a646'),
     ('servsync_expense_private.enrolled','85929c1f35f14bd878cde2f6f9a48b97'),
     ('servsync_expense_private.resolve_case','c315513404664cc65bbc0a778aca31c0'),
     ('servsync_expense_private.scope','3bdb9ffad82565d7b0c8db6a37617bb4'),
     ('servsync_expense_private.work_scope','6a8b808c228c0da0ab8f8515fae91f23'),
     ('servsync_expense_private.writer','e338864874db9793eef34a1513e184f1')
    ) b(name,h) on b.name=n.nspname||'.'||p.proname
    where p.proowner='postgres'::regrole and md5(p.prosrc)=b.h
      and p.proconfig=array['search_path=""']
      and (n.nspname='public')=has_function_privilege('authenticated',p.oid,'execute')
      and not has_function_privilege('anon',p.oid,'execute'))<>11
 or (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like '%expense%')<>6
 or exists(select from pg_proc where pronamespace not in ('public'::regnamespace,'servsync_expense_private'::regnamespace)
           and prosrc like '%servsync_expense_private%')
 or exists(select from pg_views where definition like '%servsync_expense_private%')
 or exists(select from pg_publication_tables where schemaname='servsync_expense_private')
 or exists(select from (values ('anon'),('authenticated')) a(r)
           where has_schema_privilege(r,'servsync_expense_private','usage')
             or exists(select from pg_class where relnamespace='servsync_expense_private'::regnamespace
                and relkind='r' and has_table_privilege(r,oid,'select,insert,update,delete,truncate,trigger,references')))
 then raise exception 'Expense preflight mismatch'; end if;
end $guard$;

-- No client-supplied boot binding, no implicit renewal. A new server primary
-- needs a separate review. Do not import into an already serving database.
create table servsync_expense_private.restart_reviews (
 ticket uuid primary key,
 contractor_id uuid not null,
 started_at timestamptz not null,
 database_oid oid not null,
 decision_digest bytea not null,
 reviewed_at timestamptz not null default clock_timestamp(),
 reviewed_by name not null default session_user,
 opened_at timestamptz,
 opened_by name,
 check ((opened_at is null)=(opened_by is null))
);
-- A changed case list can require re-review before reopening. Only one open
-- decision may ever exist per company and server start.
create unique index expense_one_restart_open on servsync_expense_private.restart_reviews
 (contractor_id,started_at,database_oid) where opened_at is not null;
alter table servsync_expense_private.restart_reviews enable row level security;
alter table servsync_expense_private.restart_reviews force row level security;
revoke all on servsync_expense_private.restart_reviews from public,anon,authenticated;

-- The independent operator register supplies the entire authorized case set.
-- Reconcile all hold/release and membership changes separately before review.
-- Input rows: case_id, action, subject, review_at. Never include receipt content.
create function servsync_expense_private.check_restart_cases(company uuid, cases jsonb)
returns bytea language plpgsql stable security invoker set search_path='' as $$
begin
 if jsonb_typeof(cases) is distinct from 'array'
   or exists (
     with expected as (
       select t.case_id,t.action,sha256(uuid_send(t.case_id)||uuid_send(t.subject)) subject_digest,t.review_at
       from jsonb_to_recordset(cases) as t(case_id uuid,action text,subject uuid,review_at timestamptz)
     ), actual as (
       select d.case_id,d.action,d.subject_digest,d.review_at
       from servsync_expense_private.decisions d where d.contractor_id=company
     )
     (select * from expected except all select * from actual)
     union all
     (select * from actual except all select * from expected)
   )
   or exists (
      select from jsonb_to_recordset(cases) as t(action text,subject uuid)
      join servsync_expense_private.receipts r on r.entry_id=t.subject
      where t.action='remove_receipt'
   ) then raise exception 'Reconcile the independent case register first'; end if;
 return sha256(convert_to(cases::text,'UTF8'));
end $$;

-- Two distinct private operator steps, neither reachable through app RPCs.
-- The boot timestamp is read before reconciliation and must still match.
create function servsync_expense_private.review_restart(company uuid, ticket_id uuid, expected_start timestamptz, cases jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from servsync_expense_private.enrollment where contractor_id=company and state='active' for update;
 if not found or pg_is_in_recovery() or expected_start is distinct from pg_postmaster_start_time()
    or ticket_id is null or exists(select from servsync_expense_private.decisions where case_id=ticket_id)
 then raise exception 'Invalid restart review'; end if;
 insert into servsync_expense_private.restart_reviews(ticket,contractor_id,started_at,database_oid,decision_digest)
 values(ticket_id,company,expected_start,(select oid from pg_database where datname=current_database()),
   servsync_expense_private.check_restart_cases(company,cases));
end $$;

create function servsync_expense_private.reopen_restart(company uuid, ticket_id uuid, expected_start timestamptz, cases jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from servsync_expense_private.enrollment where contractor_id=company and state='active' for update;
 if not found or pg_is_in_recovery() or expected_start is distinct from pg_postmaster_start_time()
 then raise exception 'Invalid restart reopening'; end if;
 update servsync_expense_private.restart_reviews set opened_at=clock_timestamp(),opened_by=session_user
 where ticket=ticket_id and contractor_id=company and started_at=expected_start and opened_at is null
   and database_oid=(select oid from pg_database where datname=current_database())
   and decision_digest=servsync_expense_private.check_restart_cases(company,cases);
 if not found then raise exception 'No matching pending review'; end if;
end $$;
revoke all on function servsync_expense_private.check_restart_cases(uuid,jsonb),
 servsync_expense_private.review_restart(uuid,uuid,timestamptz,jsonb),
 servsync_expense_private.reopen_restart(uuid,uuid,timestamptz,jsonb) from public,anon,authenticated;

-- Every public read requires enrolled. Writes lock enrollment then call enrolled.
create or replace function servsync_expense_private.enrolled(company uuid, manager boolean)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select from public.servsync_current_contractor_profile() ctx
      join public.contractor_profiles cp on cp.id=ctx.id and cp.account_status='active'
      join servsync_expense_private.enrollment en on en.contractor_id=cp.id and en.state='active'
      join servsync_expense_private.restart_reviews rr on rr.contractor_id=cp.id
        and rr.started_at=pg_postmaster_start_time() and rr.opened_at is not null
        and rr.database_oid=(select oid from pg_database where datname=current_database())
    where not pg_is_in_recovery() and cp.id=company and auth.uid() is not null and (auth.jwt()->>'is_anonymous') is distinct from 'true'
      and (cp.owner_user_id=auth.uid() or exists (
        select from public.contractor_team_members m where m.contractor_id=cp.id and m.user_id=auth.uid()
          and m.status='active' and (m.role in ('admin','office') or (not manager and m.role='field_tech'))
      ))
  )
$$;

do $post$
begin
 if exists(select from servsync_expense_private.restart_reviews)
 or exists(select from (values ('anon'),('authenticated')) a(r)
    where has_table_privilege(r,'servsync_expense_private.restart_reviews','select,insert,update,delete,truncate,references,trigger')
      or exists(select from pg_proc where pronamespace='servsync_expense_private'::regnamespace
                    and has_function_privilege(r,oid,'execute')))
 then raise exception 'Restart review privilege mismatch'; end if;
end $post$;
commit;
