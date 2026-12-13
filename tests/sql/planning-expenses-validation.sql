-- Isolated QA only. Load the private-job-expenses foundation and original pilot first.
begin;
create table public.contractor_work_drafts(
  id uuid primary key, contractor_id uuid, status text, launched_output_type text,
  launched_estimate_id uuid, launched_job_id uuid, launched_invoice_id uuid,
  launched_estimate_id_snapshot uuid, launched_job_id_snapshot uuid, launched_invoice_id_snapshot uuid,
  unique(id,contractor_id)
);
create table public.invoices(id uuid primary key, contractor_id uuid, job_id uuid, estimate_id uuid);
insert into contractor_work_drafts(id,contractor_id,status)
  values(uid(400),uid(10),'active'),(uid(401),uid(10),'active'),(uid(402),uid(20),'active'),
        (uid(403),uid(10),'discarded'),(uid(404),uid(10),'active');
create temporary table before_acl as select oid,proacl from pg_proc where proname like 'servsync_job_expense_%';
\ir ../../docs/migration-review/servsync-planning-expenses.sql
\ir private-job-expenses-validation.sql
reset role;
select assert(not exists(select from before_acl b left join pg_proc p on p.oid=b.oid
  where p.oid is null or p.proacl is distinct from b.proacl),'no role grants changed');
select set_config('request.jwt.claims','{}',false);
set role authenticated;
select set_config('request.jwt.claim.sub',uid(1)::text,false);
select servsync_job_expense_submit('draft',uid(400),uid(950),7500,'2026-12-12','Materials','Fictional',
 'image/png','iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/xp8AAAAASUVORK5CYII=');
select set_config('fixture.planning_entry',servsync_job_expense_view('draft',uid(400))#>>'{entries,0,id}',false);
select assert(servsync_job_expense_view('draft',uid(401))->>'costs_cents'='0','unrelated draft isolated');
select assert(servsync_job_expense_view('draft',uid(402))->>'kind'='unavailable','other contractor');
select assert(servsync_job_expense_view('draft',uid(403))->>'kind'='unavailable','discarded');
do $$ declare actor int; begin
  foreach actor in array array[2,3,5,6,7,9,99] loop
    perform set_config('request.jwt.claim.sub',uid(actor)::text,false);
    perform assert(servsync_job_expense_view('draft',uid(400))='{"kind":"unavailable"}','draft access denied');
    begin perform servsync_job_expense_submit('draft',uid(400),uid(951),1,'2026-12-12','Labor','');
      raise exception 'unauthorized cost'; exception when insufficient_privilege then null; end;
    begin perform servsync_job_expense_receipt('draft',uid(400),current_setting('fixture.planning_entry')::uuid);
      raise exception 'unauthorized receipt'; exception when insufficient_privilege then null; end;
    begin perform servsync_job_expense_void('draft',uid(400),current_setting('fixture.planning_entry')::uuid);
      raise exception 'unauthorized void'; exception when insufficient_privilege then null; end;
  end loop;
  foreach actor in array array[1,4,8] loop
    perform set_config('request.jwt.claim.sub',uid(actor)::text,false);
    perform assert(servsync_job_expense_view('draft',uid(400))->>'costs_cents'='7500','manager reopens');
  end loop;
end $$;
reset role;
update contractor_work_drafts set status='consumed',launched_output_type='estimate',
  launched_estimate_id=uid(120),launched_estimate_id_snapshot=uid(120) where id=uid(400);
insert into inspections values(uid(410),uid(10),uid(120),'in_progress');
set role authenticated;
select assert(servsync_job_expense_view('estimate',uid(120))->>'costs_cents'='7500','draft estimate');
select assert(servsync_job_expense_view('job',uid(410))->>'costs_cents'='0','one-sided link');
reset role;
update estimates set status='accepted',inspection_id=uid(410),subtotal_cents=100000 where id=uid(120);
set role authenticated;
select set_config('request.jwt.claim.sub',uid(1)::text,false);
select servsync_job_expense_submit('job',uid(410),uid(950),7500,'2026-12-12','Materials','Fictional',
 'image/png','iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/xp8AAAAASUVORK5CYII=');
select assert(servsync_job_expense_view('job',uid(410))#>>'{entries,0,id}'=current_setting('fixture.planning_entry'),'same entry after retry');
select assert(servsync_job_expense_receipt('job',uid(410),current_setting('fixture.planning_entry')::uuid)->>'media_type'='image/png','receipt follows');
select servsync_job_expense_submit('job',uid(410),uid(952),2500,'2026-12-12','Labor','Fictional');
select assert(servsync_job_expense_view('draft',uid(400))->>'projected_gross_cents'='90000','same live totals');
select servsync_job_expense_void('estimate',uid(120),current_setting('fixture.planning_entry')::uuid);
select assert(servsync_job_expense_view('job',uid(410))->>'costs_cents'='2500','shared void');
select servsync_job_expense_submit('draft',uid(401),uid(953),200,'2026-12-12','Permits','');
select servsync_job_expense_submit('draft',uid(404),uid(954),300,'2026-12-12','Other','');
reset role;
insert into inspections values(uid(411),uid(10),null,'draft');
update contractor_work_drafts set status='consumed',launched_output_type='job',
  launched_job_id=uid(411),launched_job_id_snapshot=uid(411) where id=uid(401);
insert into invoices values(uid(420),uid(10),uid(411),null);
update contractor_work_drafts set status='consumed',launched_output_type='invoice',
  launched_invoice_id=uid(420),launched_invoice_id_snapshot=uid(420) where id=uid(404);
select assert(servsync_job_expense_view('job',uid(411))->>'costs_cents'='500','direct job plus exact invoice origin');
update invoices set estimate_id=uid(120) where id=uid(420);
select assert(servsync_job_expense_view('job',uid(411))->>'costs_cents'='200','conflict isolated');
select assert(servsync_job_expense_view('draft',uid(404))->>'costs_cents'='300','retain original cost');
update contractor_work_drafts set launched_job_id_snapshot=uid(999) where id=uid(401);
select assert(servsync_job_expense_view('job',uid(411))->>'costs_cents'='0','snapshot mismatch isolated');
rollback;
