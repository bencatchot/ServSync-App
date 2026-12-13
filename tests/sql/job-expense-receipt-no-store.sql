-- Only for a fresh disposable cluster, after private-job-expenses-foundation.sql
-- and servsync-private-job-expenses.sql. Never run against shared app data.
\set ON_ERROR_STOP on
begin;
create table public.contractor_work_drafts(
  id uuid primary key, contractor_id uuid, status text, launched_output_type text,
  launched_estimate_id uuid, launched_job_id uuid, launched_invoice_id uuid,
  launched_estimate_id_snapshot uuid, launched_job_id_snapshot uuid, launched_invoice_id_snapshot uuid,
  unique(id,contractor_id)
);
create table public.invoices(id uuid primary key, contractor_id uuid, job_id uuid, estimate_id uuid);
\ir ../../docs/migration-review/servsync-planning-expenses.sql
create temporary table original_receipt as
  select oid, proowner, proacl, proconfig, prosecdef, prosrc from pg_proc
  where oid='public.servsync_job_expense_receipt(text,uuid,uuid)'::regprocedure;
commit;

\ir ../../docs/migration-review/servsync-job-expense-receipt-no-store.sql
begin;
set local response.headers='[{"X-Fixture":"preserved"}]';
-- Includes a successful retrieval, a mismatched scope and a technician denied.
\ir private-job-expenses-validation.sql
reset role;
select assert(exists(select from original_receipt b join pg_proc p using(oid)
  where p.proowner=b.proowner and p.proacl is not distinct from b.proacl
  and p.proconfig=b.proconfig and p.prosecdef=b.prosecdef),'receipt metadata unchanged');
select assert(current_setting('response.headers')::jsonb @>
  '[{"X-Fixture":"preserved"},{"Cache-Control":"private, no-store"}]'::jsonb,'private with other headers');
commit;

select assert(nullif(current_setting('response.headers',true),'') is null,'no next-transaction header');
\ir ../../docs/migration-review/servsync-job-expense-receipt-no-store.rollback.sql
select assert(exists(select from original_receipt b join pg_proc p using(oid)
  where p.prosrc=b.prosrc and p.proacl is not distinct from b.proacl),'rollback baseline');
