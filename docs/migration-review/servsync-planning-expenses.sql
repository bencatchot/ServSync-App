-- Sandbox pilot after servsync-private-job-expenses.sql. Apply atomically.
-- Keep existing grants, RLS, receipts and request keys. Never copy costs on launch.
set local lock_timeout = '4s';
do $$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      join (values
        ('servsync_expense_private','scope','3bdb9ffad82565d7b0c8db6a37617bb4'),
        ('public','servsync_job_expense_view','ca85be25659d4e4d4b992fc0b1805aac'),
        ('public','servsync_job_expense_submit','024a55a0e2f51de6ce6c41f71dd4d0dd'),
        ('public','servsync_job_expense_receipt','bb777f9b6008c21daa7057d762e898ca'),
        ('public','servsync_job_expense_void','b37b805d68ca981770719196bf69e68f')
      ) expected(ns,fn,body) on n.nspname=expected.ns and p.proname=expected.fn
      where md5(p.prosrc)=expected.body and p.prosecdef) <> 5
    or not exists (select from pg_constraint where conrelid='servsync_expense_private.entries'::regclass
      and conname='entries_check' and pg_get_constraintdef(oid)='CHECK ((num_nonnulls(job_id, estimate_id) = 1))')
  then raise exception 'Unexpected private ledger baseline'; end if;
end $$;

alter table servsync_expense_private.entries
  add column draft_id uuid,
  add constraint expense_draft_owner foreign key (draft_id,contractor_id)
    references public.contractor_work_drafts(id,contractor_id) on delete restrict,
  add constraint expense_single_origin check (num_nonnulls(job_id,estimate_id,draft_id)=1),
  drop constraint entries_check;
create index expense_entries_draft on servsync_expense_private.entries(contractor_id,draft_id,created_at desc,id)
  where draft_id is not null and voided_at is null;

-- Only a live, matching output can carry draft expenses into a document ledger.
-- An invoice can connect only through its own saved, non-conflicting work IDs.
create function servsync_expense_private.work_scope(p_kind text,p_id uuid)
returns table(contractor_id uuid,estimate_id uuid,job_id uuid,manager boolean,
              tech_member_id uuid,accepted_pre_tax_cents integer,draft_ids uuid[])
language sql stable security invoker set search_path = '' as $$
  with drafts as (
    select d.id,d.contractor_id,
      case when d.status='consumed' and d.launched_output_type='job'
             and d.launched_job_id=d.launched_job_id_snapshot then d.launched_job_id
           else i.job_id end as job_id,
      case when d.status='consumed' and d.launched_output_type='estimate'
             and d.launched_estimate_id=d.launched_estimate_id_snapshot then d.launched_estimate_id
           else i.estimate_id end as estimate_id
    from public.servsync_current_contractor_profile() c
    join public.contractor_profiles cp on cp.id=c.id and cp.account_status='active'
    join public.contractor_work_drafts d on d.contractor_id=cp.id and d.status in ('active','consumed')
    left join public.invoices i on d.status='consumed' and d.launched_output_type='invoice'
      and d.launched_invoice_id=d.launched_invoice_id_snapshot
      and i.contractor_id=d.contractor_id and i.id=d.launched_invoice_id
    where auth.uid() is not null and not coalesce((auth.jwt()->>'is_anonymous')='true',false)
      and (cp.owner_user_id=auth.uid() or exists (
        select from public.contractor_team_members m where m.contractor_id=cp.id
          and m.user_id=auth.uid() and m.status='active' and m.role in ('admin','office')))
  ), origin as (
    select * from drafts where p_kind='draft' and id=p_id
  ), resolved as (
    select s.* from servsync_expense_private.scope(p_kind,p_id) s
    union all
    select s.* from origin d
    cross join lateral servsync_expense_private.scope(
      case when d.job_id is not null then 'job' else 'estimate' end,
      coalesce(d.job_id,d.estimate_id)) s
    where s.contractor_id=d.contractor_id and s.manager
      and (d.estimate_id is null or d.estimate_id=s.estimate_id)
      and (d.job_id is null or d.job_id=s.job_id)
  )
  select s.*, array(select d.id from drafts d where s.manager and d.contractor_id=s.contractor_id
      and (d.estimate_id=s.estimate_id or d.job_id=s.job_id)
      and (d.job_id is null or d.job_id=s.job_id)
      and (d.estimate_id is null or d.estimate_id=s.estimate_id))
    from resolved s
  union all
  select d.contractor_id,null::uuid,null::uuid,true,null::uuid,null::integer,array[d.id]
    from origin d where not exists(select from resolved)
$$;
revoke all on function servsync_expense_private.work_scope(text,uuid) from public, anon, authenticated;

-- Replace bodies in place to preserve all existing function privileges and signatures.

create or replace function public.servsync_job_expense_view(p_kind text,p_id uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  select * into s from servsync_expense_private.work_scope(p_kind,p_id);
  if not found then return jsonb_build_object('kind','unavailable'); end if;
  if not s.manager then return jsonb_build_object('kind','capture'); end if;
  return (
    with costs as (
      select e.id,e.amount_cents,e.vendor,e.purchase_date,e.category,e.created_at
      from servsync_expense_private.entries e
      where e.contractor_id=s.contractor_id and e.voided_at is null
        and (e.estimate_id=s.estimate_id or e.job_id=s.job_id or e.draft_id=any(s.draft_ids))
    ), total as (
      select coalesce(sum(amount_cents::bigint),0) amount from costs
    ), page as (
      select c.*, r.entry_id is not null has_receipt
      from costs c
      left join servsync_expense_private.receipts r on r.entry_id=c.id
      where p_before is null or (c.created_at,c.id)<(p_before,p_before_id)
      order by c.created_at desc,c.id desc limit 25
    )
    select jsonb_build_object('kind','manage','costs_cents',total.amount,'accepted_pre_tax_cents',s.accepted_pre_tax_cents,
      'projected_gross_cents',s.accepted_pre_tax_cents-total.amount,'entries',
      coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb))
    from total
  );
end $$;

create or replace function public.servsync_job_expense_submit(p_kind text,p_id uuid,p_request_id uuid,p_amount_cents integer,p_purchase_date date,
  p_category text,p_vendor text,p_media_type text default null,p_photo_base64 text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s record; new_id uuid; photo bytea;
begin
  select * into s from servsync_expense_private.work_scope(p_kind,p_id);
  if not found then raise insufficient_privilege using message = 'Expense submission unavailable.'; end if;
  if not s.manager then
    -- Serialize with membership/assignment revocation and scope changes on this job.
    perform 1 from servsync_expense_private.assignments a
      join public.contractor_team_members m on m.id=a.member_id and m.status='active' and m.role='field_tech'
      join public.inspections j on j.id=a.job_id and j.contractor_id=a.contractor_id and j.job_status in ('scheduled','in_progress','completed')
      where a.contractor_id=s.contractor_id and m.contractor_id=s.contractor_id and m.user_id=auth.uid()
        and a.job_id=s.job_id and a.member_id=s.tech_member_id
      for share of a,m,j;
    if not found then raise insufficient_privilege using message='Expense submission unavailable.'; end if;
  end if;
  if p_request_id is null or p_amount_cents is null or p_amount_cents<=0 or p_purchase_date is null
    or not isfinite(p_purchase_date)
    or p_category is null or p_category not in ('Materials','Labor','Subcontractors','Equipment','Permits','Other')
    or char_length(coalesce(p_vendor,''))>140 or (p_media_type is null)<>(p_photo_base64 is null) then
    raise invalid_parameter_value using message='Check the expense details.';
  end if;
  if p_photo_base64 is not null then
    if p_media_type not in ('image/jpeg','image/png') or char_length(p_photo_base64)>4194304 then
      raise invalid_parameter_value using message='Use a JPG or PNG receipt at most 3 MB.';
    end if;
    begin
      photo := decode(p_photo_base64,'base64');
    exception when data_exception then
      raise invalid_parameter_value using message='Could not read the receipt.';
    end;
    if octet_length(photo)>3145728
      or (p_media_type='image/png' and (octet_length(photo)<24 or substring(photo from 1 for 8)<>decode('89504e470d0a1a0a','hex')))
      or (p_media_type='image/jpeg' and (octet_length(photo)<5 or substring(photo from 1 for 3)<>decode('ffd8ff','hex'))) then
      raise invalid_parameter_value using message='Use a JPG or PNG receipt at most 3 MB.';
    end if;
  end if;
  insert into servsync_expense_private.entries(contractor_id,job_id,estimate_id,draft_id,actor_id,request_id,amount_cents,purchase_date,category,vendor)
    values(s.contractor_id,case when p_kind='job' then p_id end,case when p_kind='estimate' then p_id end,
           case when p_kind='draft' then p_id end,auth.uid(),p_request_id,p_amount_cents,p_purchase_date,p_category,btrim(coalesce(p_vendor,'')))
    on conflict(contractor_id,actor_id,request_id) do nothing returning id into new_id;
  if new_id is null then
    if not exists(select 1 from servsync_expense_private.entries e
      left join servsync_expense_private.receipts r on r.entry_id=e.id
      where e.contractor_id=s.contractor_id and e.actor_id=auth.uid() and e.request_id=p_request_id
        and (e.estimate_id=s.estimate_id or e.job_id=s.job_id or e.draft_id=any(s.draft_ids))
        and e.amount_cents=p_amount_cents and e.purchase_date=p_purchase_date and e.category=p_category
        and e.vendor=btrim(coalesce(p_vendor,''))
        and r.media_type is not distinct from p_media_type and r.data is not distinct from photo)
    then raise invalid_parameter_value using message='This expense submission could not be confirmed.'; end if;
    return;
  end if;
  if photo is not null then
    insert into servsync_expense_private.receipts values(new_id,p_media_type,photo);
  end if;
end $$;

create or replace function public.servsync_job_expense_receipt(p_kind text,p_id uuid,p_expense_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s record; response jsonb;
begin
  select * into s from servsync_expense_private.work_scope(p_kind,p_id);
  if not found or not s.manager then raise insufficient_privilege using message='Receipt unavailable.'; end if;
  select jsonb_build_object('media_type',r.media_type,'base64',replace(encode(r.data,'base64'),chr(10),''))
    into response from servsync_expense_private.entries e join servsync_expense_private.receipts r on r.entry_id=e.id
    where e.id=p_expense_id and e.voided_at is null and e.contractor_id=s.contractor_id
      and (e.estimate_id=s.estimate_id or e.job_id=s.job_id or e.draft_id=any(s.draft_ids));
  if response is null then raise insufficient_privilege using message='Receipt unavailable.'; end if;
  return response;
end $$;

create or replace function public.servsync_job_expense_void(p_kind text,p_id uuid,p_expense_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  select * into s from servsync_expense_private.work_scope(p_kind,p_id);
  if not found or not s.manager then raise insufficient_privilege using message='Expense unavailable.'; end if;
  update servsync_expense_private.entries e set voided_at=now(),voided_by=auth.uid()
    where e.id=p_expense_id and e.voided_at is null and e.contractor_id=s.contractor_id
      and (e.estimate_id=s.estimate_id or e.job_id=s.job_id or e.draft_id=any(s.draft_ids));
  if not found then raise insufficient_privilege using message='Expense unavailable.'; end if;
end $$;
