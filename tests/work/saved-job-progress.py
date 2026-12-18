#!/usr/bin/env python3
"""Run only inside a fresh local cluster with synthetic schema and stubbed identity helpers."""
import os, pathlib, subprocess, tempfile
root = pathlib.Path(__file__).resolve().parents[2]
def function(file,name):
    body=(root/file).read_text().split('create or replace function public.'+name+'(',1)[1].split('$$;',1)[0]
    return 'create or replace function public.'+name+'('+body+'$$;\n'
with tempfile.TemporaryDirectory(prefix='ss-work-') as tmp:
    env={**os.environ, 'PGHOST':tmp, 'PGDATABASE':'postgres','PGPORT':'55981','PGUSER':'postgres'}
    def run(*args,**opts):
        return subprocess.run(args,env=env,check=True,text=True,**opts)
    run('initdb','-U','postgres','-D',tmp+'/db','-A','trust','--no-locale','-E','UTF8',stdout=subprocess.DEVNULL)
    run('pg_ctl','-D',tmp+'/db','-l',tmp+'/log','-o',f"-k {tmp} -p 55981 -c listen_addresses=''","-w","start")
    try:
        def sql(s):
            return run('psql','-XqAt','-v','ON_ERROR_STOP=1',input=s,stdout=subprocess.PIPE).stdout.strip()
        sql((root/'tests/work/saved-job-fixture.sql').read_text()+
            function('servsync-durable-draft-launch-foundation.sql','servsync_private_launch_work_draft_as_job')+
            function('servsync-durable-draft-invoice-launch-foundation.sql','servsync_launch_work_draft')+
            function('servsync-multiple-invoices-foundation.sql','servsync_create_partial_invoice_from_job')+
            (root/'docs/migration-review/servsync-direct-job-status.sql').read_text()+
            (root/'docs/migration-review/servsync-saved-job-progress.sql').read_text())
        sql((root/'tests/work/saved-job-checks.sql').read_text())
        from concurrent.futures import ThreadPoolExecutor
        cid,uid,plan,line=sql("""select d.contractor_id,p.owner_user_id,gen_random_uuid(),gen_random_uuid()
          from contractor_work_drafts d join contractor_profiles p on p.id=d.contractor_id limit 1;""").split('|')
        context=f"set mock.uid='{uid}';set mock.role='owner';set role authenticated;set statement_timeout='4s';"
        sql(f"""insert into contractor_work_drafts(id,contractor_id,local_contact_id,title,status,work_format)
            values('{plan}','{cid}',gen_random_uuid(),'Parallel save','active','standard');
            insert into contractor_work_draft_items(id,draft_id,contractor_id,title,quantity,line_type,unit_price_cents)
            values('{line}','{plan}','{cid}','Synthetic part',1,'material',800);""")
        revision=sql(context+f"""select entry->>'revision' from jsonb_array_elements(
            servsync_direct_job_states('{cid}')->'plans') entry where entry->>'draft'='{plan}';""")
        def compete(action):
            return sql(context+f"""do $$begin
                perform servsync_direct_job_states('{cid}','{action}','{plan}',null,'{revision}');
                perform pg_sleep(0.1);
                exception when sqlstate 'PT409' then null; end$$;""")
        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(compete,['close_plan','complete_plan:'+line,'complete_plan:'+line]))
        assert sql(f"""select (closed_at is not null)::int+(select count(*) from contractor_work_draft_launches
            where draft_id='{plan}') from servsync_saved_job_progress where draft_id='{plan}';""")=='1'
        assert sql("select count(*) from invoices;")=='1'
        print('PASS concurrent authenticated close vs duplicate completion')
        print('PASS saved job, closed guard, owner checks, work items, invoice reservations')
    finally:
        run('pg_ctl','-D',tmp+'/db','-m','fast','-w','stop')
