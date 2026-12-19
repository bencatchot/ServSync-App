-- Fixtures live only in the disposable local cluster (saved-job-progress.py).
do $$
declare
  owner_id uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); company uuid:=gen_random_uuid();
  plan uuid:=gen_random_uuid(); line uuid:=gen_random_uuid(); item uuid; second_item uuid;
  version uuid; prior uuid; job uuid; invoice uuid; result jsonb; role_name text;
begin
  insert into public.profiles values(owner_id),(other);
  insert into public.contractor_profiles values(company,owner_id),(other,other);
  insert into public.contractor_work_drafts(id,contractor_id,local_contact_id,status,title,work_format)
    values(plan,company,gen_random_uuid(),'active','Fictional tap replacement','standard');
  assert not has_table_privilege('authenticated','public.servsync_saved_job_progress','select,insert,update,delete');
  assert not has_function_privilege('anon','public.servsync_direct_job_states(uuid,text,uuid,uuid,uuid)','execute');
  assert not has_function_privilege('authenticated','public.servsync_guard_closed_saved_job()','execute');
  foreach role_name in array array['other','reader','homeowner','tech','office','readonly_owner'] loop
    perform set_config('mock.uid',case when role_name='readonly_owner' then owner_id else other end::text,true);
    perform set_config('mock.role',role_name,true);
    begin
      perform public.servsync_direct_job_states(company,'close_plan',plan,null,gen_random_uuid());
      assert false;
    exception when insufficient_privilege then null; end;
    begin
      perform public.servsync_direct_job_states(company,'complete_plan:'||line,plan,null,gen_random_uuid());
      assert false;
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('mock.uid',owner_id::text,true);
  perform set_config('mock.role','owner',true);
  for i in 1..2 loop
    if i=2 then insert into public.mock_expense values(plan,1234); end if;
    prior:=(public.servsync_direct_job_states(company)#>>'{plans,0,revision}')::uuid;
    result:=public.servsync_direct_job_states(company,'close_plan',plan,null,prior);
    assert result#>>'{plans,0,closed}'='true';
    assert public.servsync_direct_job_states(company,'close_plan',plan,null,prior)=result;
    assert not exists(select from public.inspections) and not exists(select from public.invoices);
    begin update public.contractor_work_drafts set status='discarded' where id=plan;
      assert false; exception when sqlstate 'PT409' then null; end;
    begin update public.contractor_work_drafts set title='Overwrite' where id=plan;
      assert false; exception when sqlstate 'PT409' then null; end;
    begin update public.contractor_work_drafts set intended_output='invoice' where id=plan;
      assert false; exception when sqlstate 'PT409' then null; end;
    version:=(result#>>'{plans,0,revision}')::uuid;
    result:=public.servsync_direct_job_states(company,'reopen_plan',plan,null,version);
    assert result#>>'{plans,0,closed}'='false';
    begin perform public.servsync_direct_job_states(company,'close_plan',plan,null,prior);
      assert false; exception when sqlstate 'PT409' then null; end;
  end loop;
  version:=(result#>>'{plans,0,revision}')::uuid;
  insert into public.contractor_work_draft_items(id,draft_id,contractor_id,title,line_type,quantity,unit_price_cents,sort_order)
    values(line,plan,company,'Same fitting','material',1,8000,1),
      (gen_random_uuid(),plan,company,'Same fitting','material',1,12000,0);
  update public.contractor_work_drafts set updated_at=clock_timestamp() where id=plan;
  begin perform public.servsync_direct_job_states(company,'complete_plan:'||line,plan,null,version);
    assert false; exception when sqlstate 'PT409' then null; end;
  version:=(public.servsync_direct_job_states(company)#>>'{plans,0,revision}')::uuid;
  begin perform public.servsync_direct_job_states(company,'complete_plan:'||gen_random_uuid(),plan,null,version);
    assert false; exception when insufficient_privilege then null; end;
  result:=public.servsync_direct_job_states(company,'complete_plan:'||line,plan,null,version);
  assert public.servsync_direct_job_states(company,'complete_plan:'||line,plan,null,version)=result;
  job:=(result#>>'{plans,0,job}')::uuid;
  assert job is not null and (select count(*)=1 from public.inspections);
  assert (select count(*)=1 from public.contractor_work_draft_launches where draft_id=plan and launched_job_id=job);
  assert (select count(*)=1 and sum(cents)=1234 from public.mock_expense where mock_expense.plan=(select id from public.contractor_work_drafts));
  assert not exists(select from public.invoices);
  select id into strict item from public.job_work_items where inspection_id=job and completion_status='completed' and title='Same fitting' and unit_price_cents=8000;
  select id into strict second_item from public.job_work_items where inspection_id=job and completion_status='open' and title='Same fitting' and unit_price_cents=12000;
  begin perform public.servsync_create_partial_invoice_from_job(job,array[second_item]);
    assert false; exception when raise_exception then assert sqlerrm like 'Only completed%'; end;
  invoice:=(public.servsync_create_partial_invoice_from_job(job,array[item])->>'invoice_id')::uuid;
  assert (select subtotal_cents=8000 and status='draft' and amount_paid_cents=0 from public.invoices where id=invoice);
  assert (select count(*)=1 and bool_and(job_work_item_id=item and unit_price_cents=8000)
    from public.invoice_line_items where invoice_id=invoice);
  assert (select count(*)=1 and bool_and(job_work_item_id=second_item)
    from public.invoice_backlog_items where invoice_id=invoice);
  assert (select reserved_invoice_id is null and billing_status='unbilled'
    from public.job_work_items where id=second_item);
  assert (select job_id=job from public.invoices where id=invoice);
  begin perform public.servsync_create_partial_invoice_from_job(job,array[item]);
    assert false; exception when raise_exception then assert sqlerrm like 'One or more selected work items are already%'; end;
  result:=public.servsync_direct_job_states(company,'complete_work:'||second_item,plan,null,(result#>>'{plans,0,revision}')::uuid);
  assert (select count(*)=2 from public.job_work_items where completion_status='completed');
  assert (select billing_status='unbilled' and reserved_invoice_id is null and unit_price_cents=12000
    from public.job_work_items where id=second_item);
  assert (select reserved_invoice_id=invoice and billing_status='drafted' from public.job_work_items where id=item);
  assert (select count(*)=1 from public.invoices);
  begin perform public.servsync_direct_job_states(company,'close_plan',plan,null,(result#>>'{plans,0,revision}')::uuid);
    assert false; exception when insufficient_privilege then null; end;
end $$;
