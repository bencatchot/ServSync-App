-- REVIEW ONLY. After planning and receipt no-store. No automatic enrollments.
begin;
set local lock_timeout = '4s';
do $guard$
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      join (values
        ('servsync_expense_private.scope','0585bffc4c2888e7cbb11d003f401c966ab3e23d752be88005b26ab56969a3f7'),
        ('public.servsync_job_expense_view','5776a26868ad2497264685cf219876c4d67dd41d148b11884e48d97704506bfc'),
        ('public.servsync_job_expense_submit','50c677f6048e31e400f15e36ebe399e9fbee28965ab58d543458b89d5ed909ac'),
        ('public.servsync_job_expense_receipt','3dcf3ca64d25800c40c8dd1a1c4f84406b10b6ab7c5ea46dabf46d0adbc15504'),
        ('public.servsync_job_expense_void','f84617ba1c986c1212303dd8a7727123dbc5a931ea1382a876f3d1eaba9e5bb2'),
        ('public.servsync_job_expense_techs','5303e95ce08f0be197104a86bd42c99fa1c60a6dd417dc2fccd187c6dd957c17'),
        ('public.servsync_set_job_expense_tech','e3a0b449cef3d183d966fac97d96a2898b7631d9452b9834bec74112969357e9'),
        ('servsync_expense_private.work_scope','1c2d0586f2a99b77dc4af128b99938b38aaf884c20223277a05dfe6337f5498d')
      ) expected(fn,digest) on n.nspname||'.'||p.proname=expected.fn
      where encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=expected.digest
        and p.prosecdef=(expected.fn <> 'servsync_expense_private.work_scope') and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
        and (n.nspname <> 'public' or (has_function_privilege('authenticated',p.oid,'execute')
          and not has_function_privilege('anon',p.oid,'execute')))) <> 8
      or (select count(*) from pg_proc where pronamespace='public'::regnamespace
        and proname ~ '^servsync_(set_)?job_expense_') <> 6
  then raise exception 'Unexpected expense RPC baseline'; end if;
end $guard$;

create table servsync_expense_private.enrollment (
  contractor_id uuid primary key references public.contractor_profiles(id) on delete cascade,
  state text not null default 'off' check (state in ('active','off','held','closed')),
  hold_case uuid,
  review_at timestamptz,
  check ((state='held')=(hold_case is not null) and (state='held')=(review_at is not null))
);
create table servsync_expense_private.decisions (
  case_id uuid primary key,
  contractor_id uuid not null,
  action text not null check (action in ('hold','release','remove_receipt','detach_member','close_company')),
  subject_digest bytea not null,
  decided_at timestamptz not null default now(),
  review_at timestamptz
);
alter table servsync_expense_private.enrollment enable row level security;
alter table servsync_expense_private.enrollment force row level security;
alter table servsync_expense_private.decisions enable row level security;
alter table servsync_expense_private.decisions force row level security;
revoke all on servsync_expense_private.enrollment,servsync_expense_private.decisions from public,anon,authenticated;

-- The user may depart while the business retains the entry. Null only via reviewed minimization.
alter table servsync_expense_private.entries alter column actor_id drop not null;

create function servsync_expense_private.enrolled(company uuid, manager boolean)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select from public.servsync_current_contractor_profile() ctx
      join public.contractor_profiles cp on cp.id=ctx.id and cp.account_status='active'
      join servsync_expense_private.enrollment en on en.contractor_id=cp.id and en.state='active'
    where cp.id=company and auth.uid() is not null and (auth.jwt()->>'is_anonymous') is distinct from 'true'
      and (cp.owner_user_id=auth.uid() or exists (
        select from public.contractor_team_members m where m.contractor_id=cp.id and m.user_id=auth.uid()
          and m.status='active' and (m.role in ('admin','office') or (not manager and m.role='field_tech'))
      ))
  )
$$;
-- Serialize writes with freeze/closure, ownership transfer, and membership revocation.
-- Tech writes additionally lock the exact job and assignment in submit.
create function servsync_expense_private.writer(company uuid, manager boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from servsync_expense_private.enrollment where contractor_id=company and state='active' for share;
  if not found then return false; end if;
  perform 1 from public.contractor_profiles where id=company and account_status='active' for share;
  if not found then return false; end if;
  perform 1 from public.contractor_team_members where contractor_id=company and user_id=auth.uid() for share;
  return servsync_expense_private.enrolled(company,manager);
end $$;
revoke all on function servsync_expense_private.enrolled(uuid,boolean),
  servsync_expense_private.writer(uuid,boolean) from public,anon,authenticated;

-- Operator-only. The external privacy case authorizes each exact action. Store no narrative,
-- images or user IDs in this replay journal. Release names the original hold case.
create function servsync_expense_private.resolve_case(
  ticket uuid, company uuid, operation text, subject uuid, revisit timestamptz default null
) returns void language plpgsql security invoker set search_path='' as $$
declare
  current_state servsync_expense_private.enrollment%rowtype;
  prior servsync_expense_private.decisions%rowtype;
  fingerprint bytea := sha256(uuid_send(ticket)||uuid_send(subject));
  proprietor uuid;
begin
  if num_nonnulls(ticket,company,operation,subject)<>4 or ((operation='hold')<>(revisit is not null))
    then raise exception 'Invalid case'; end if;
  select * into current_state from servsync_expense_private.enrollment where contractor_id=company for update;
  select * into prior from servsync_expense_private.decisions where case_id=ticket;
  if found then
    if (prior.contractor_id,prior.action,prior.subject_digest,prior.review_at)
       is distinct from (company,operation,fingerprint,revisit) then raise exception 'Conflicting case'; end if;
    return;
  end if;
  if current_state.state is null or current_state.state='closed' then raise exception 'Missing or closed'; end if;
  select owner_user_id into strict proprietor from public.contractor_profiles where id=company for update;
  if operation='hold' and subject=company and current_state.state in ('active','off') and isfinite(revisit) then
    update servsync_expense_private.enrollment set state='held',hold_case=ticket,review_at=revisit where contractor_id=company;
  elsif operation='release' and current_state.state='held' and current_state.hold_case=subject then
    update servsync_expense_private.enrollment set state='off',hold_case=null,review_at=null where contractor_id=company;
  elsif current_state.state<>'off' then
    raise exception 'Freeze and resolve any holds first';
  elsif operation='remove_receipt' then
    delete from servsync_expense_private.receipts r using servsync_expense_private.entries e
      where r.entry_id=subject and e.id=r.entry_id and e.contractor_id=company;
    if not found then raise exception 'Receipt not found'; end if;
  elsif operation='detach_member' then
    perform 1 from public.contractor_team_members where contractor_id=company and user_id=subject for update;
    if subject=proprietor or exists(select from public.contractor_team_members
        where contractor_id=company and user_id=subject and status='active')
      or not (found or exists(select from servsync_expense_private.entries where contractor_id=company and subject in (actor_id,voided_by)))
      then raise exception 'Departure unconfirmed'; end if;
    delete from servsync_expense_private.assignments a using public.contractor_team_members m
      where a.contractor_id=company and m.contractor_id=company and a.member_id=m.id and m.user_id=subject;
    update servsync_expense_private.entries set actor_id=nullif(actor_id,subject),voided_by=nullif(voided_by,subject)
      where contractor_id=company and subject in (actor_id,voided_by);
  elsif operation='close_company' and subject=proprietor then
    perform 1 from public.contractor_team_members where contractor_id=company for update;
    if exists(select from public.contractor_team_members where contractor_id=company
        and user_id is distinct from subject and status='active') then raise exception 'Review handover'; end if;
    delete from servsync_expense_private.receipts r using servsync_expense_private.entries e
      where e.contractor_id=company and e.id=r.entry_id;
    delete from servsync_expense_private.entries where contractor_id=company;
    delete from servsync_expense_private.assignments where contractor_id=company;
    update servsync_expense_private.enrollment set state='closed' where contractor_id=company;
  else
    raise exception 'Invalid operation or subject';
  end if;
  insert into servsync_expense_private.decisions(case_id,contractor_id,action,subject_digest,review_at)
    values(ticket,company,operation,fingerprint,revisit);
end $$;
revoke all on function servsync_expense_private.resolve_case(uuid,uuid,text,uuid,timestamptz) from public,anon,authenticated;

create or replace function public.servsync_job_expense_view(p_kind text,p_id uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  -- Discovery only, no work or identity returned. Old servers return unavailable.
  if p_kind='access' then
    return jsonb_build_object('kind',case when servsync_expense_private.enrolled(p_id,false) then 'access' else 'unavailable' end);
  end if;
  select * into s from servsync_expense_private.work_scope(p_kind,p_id);
  if not found or servsync_expense_private.enrolled(s.contractor_id,s.manager) is not true then return jsonb_build_object('kind','unavailable'); end if;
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
    select jsonb_build_object('kind','manage',
      'aliases',array_remove(array['job:'||s.job_id,'estimate:'||s.estimate_id] ||
        array(select 'draft:'||x from unnest(s.draft_ids) x), null),
      'costs_cents',total.amount,'accepted_pre_tax_cents',s.accepted_pre_tax_cents,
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
  if not found or servsync_expense_private.writer(s.contractor_id,s.manager) is not true then raise insufficient_privilege using message = 'Expense submission unavailable.'; end if;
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
  if not found or servsync_expense_private.enrolled(s.contractor_id,s.manager) is not true or not s.manager then raise insufficient_privilege using message='Receipt unavailable.'; end if;
  select jsonb_build_object('media_type',r.media_type,'base64',replace(encode(r.data,'base64'),chr(10),''))
    into response from servsync_expense_private.entries e join servsync_expense_private.receipts r on r.entry_id=e.id
    where e.id=p_expense_id and e.voided_at is null and e.contractor_id=s.contractor_id
      and (e.estimate_id=s.estimate_id or e.job_id=s.job_id or e.draft_id=any(s.draft_ids));
  if response is null then raise insufficient_privilege using message='Receipt unavailable.'; end if;
  -- This response contains the receipt itself. Keep other PostgREST headers.
  perform pg_catalog.set_config('response.headers', (
    coalesce(nullif(pg_catalog.current_setting('response.headers',true),'')::jsonb, '[]'::jsonb)
      || '[{"Cache-Control":"private, no-store"}]'::jsonb
  )::text, true);
  return response;
end $$;

create or replace function public.servsync_job_expense_void(p_kind text,p_id uuid,p_expense_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  select * into s from servsync_expense_private.work_scope(p_kind,p_id);
  if not found or servsync_expense_private.writer(s.contractor_id,s.manager) is not true or not s.manager then raise insufficient_privilege using message='Expense unavailable.'; end if;
  update servsync_expense_private.entries e set voided_at=now(),voided_by=auth.uid()
    where e.id=p_expense_id and e.voided_at is null and e.contractor_id=s.contractor_id
      and (e.estimate_id=s.estimate_id or e.job_id=s.job_id or e.draft_id=any(s.draft_ids));
  if not found then raise insufficient_privilege using message='Expense unavailable.'; end if;
end $$;

create or replace function public.servsync_job_expense_techs(p_job_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  select * into s from servsync_expense_private.scope('job',p_job_id);
  if not found or servsync_expense_private.enrolled(s.contractor_id,s.manager) is not true or not s.manager then raise insufficient_privilege using message='Job assignment unavailable.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',coalesce(nullif(btrim(m.display_name),''),'Field technician'),
    'assigned',a.job_id is not null) order by m.display_name,m.id)
    from public.contractor_team_members m left join servsync_expense_private.assignments a
    on a.member_id=m.id and a.job_id=s.job_id and a.contractor_id=s.contractor_id
    where m.contractor_id=s.contractor_id and m.status='active' and m.role='field_tech'),'[]'::jsonb);
end $$;

create or replace function public.servsync_set_job_expense_tech(p_job_id uuid,p_member_id uuid,p_assigned boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  select * into s from servsync_expense_private.scope('job',p_job_id);
  if not found or servsync_expense_private.writer(s.contractor_id,s.manager) is not true or not s.manager or p_assigned is null then raise insufficient_privilege using message='Job assignment unavailable.'; end if;
  if p_assigned then
    perform 1 from public.contractor_team_members m where m.id=p_member_id and m.contractor_id=s.contractor_id
      and m.role='field_tech' and m.status='active' for share;
    if not found then raise insufficient_privilege using message='Job assignment unavailable.'; end if;
    insert into servsync_expense_private.assignments(contractor_id,job_id,member_id)
      values(s.contractor_id,s.job_id,p_member_id) on conflict do nothing;
  else
    delete from servsync_expense_private.assignments where contractor_id=s.contractor_id and job_id=s.job_id and member_id=p_member_id;
  end if;
end $$;

commit;
