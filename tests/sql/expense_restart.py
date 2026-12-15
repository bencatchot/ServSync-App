"""Synthetic Unix sockets only. PG_BIN (PostgreSQL 17), PGRST_BIN and full git history required.
Uses the pinned #613 schema and no external endpoints. Run from repo root."""

from pathlib import Path
import zlib, struct
import subprocess as sp, tempfile, os, socket, time, http.client, json, base64, hashlib, re

env = {"PATH": "/usr/bin:/bin", "LC_ALL": "C"}
here = Path("tests/sql")
review = Path("docs/migration-review")
pg = Path(os.environ["PG_BIN"])
gateway_bin = Path(os.environ["PGRST_BIN"]).resolve()


def cmd(*args, body=None):
    p = sp.run(args, env=env, input=body.encode() if body else None, capture_output=True)
    if p.returncode:
        raise RuntimeError("Failed at " + Path(args[0]).name + " (output suppressed)")
    return p.stdout.decode().strip()


def sql(body):
    return cmd(
        pg / "psql",
        "-XqAt",
        "-U",
        "postgres",
        "-p",
        "55483",
        "-h",
        td,
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        body=body,
    )


def uid(n):
    return "10000000-0000-0000-0000-" + str(n).zfill(12)


def check(message):
    print("PASS", message, flush=True)


class UnixHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(5)
        self.sock.connect(td + "/http")


def post(actor=1, kind="draft", n=400, view=False):
    c = UnixHTTP("localhost")
    params = {"p_kind": kind, "p_id": uid(n)}
    if not view:
        params["p_expense_id"] = expense
    c.request(
        "POST",
        "/rpc/servsync_job_expense_" + ("view" if view else "receipt"),
        json.dumps(params),
        {"Content-Type": "application/json", "X-Fixture": str(actor)},
    )
    r = c.getresponse()
    data = json.loads(r.read())
    c.close()
    return r.status, r.getheader("Cache-Control"), data, r.getheader("X-Fixture-Check")


def allowed(actor=1, kind="draft", n=400, cache="private, no-store"):
    status, header, data, other = post(actor, kind, n)
    assert status == 200 and header == cache and other == "preserved", (status, header, other)
    assert (
        set(data) == {"media_type", "base64"}
        and data["media_type"] == "image/png"
        and base64.b64decode(data["base64"]) == image
    )


def denied(*args):
    status, header, data, _ = post(*args)
    assert (
        status in (401, 403)
        and data.get("code") == "42501"
        and "base64" not in data
        and "media_type" not in data
    ), status



def pinned(path):
    return sp.check_output(['git','show','9f2fbac110ce28494209df56a840b8211416dfc5:'+str(path)]).decode()

def png(rgb):
    def chunk(k,v):
        return struct.pack('>I',len(v))+k+v+struct.pack('>I',zlib.crc32(k+v))
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',1,1,8,2,0,0,0))
            +chunk(b'IDAT',zlib.compress(b'\0'+rgb))+chunk(b'IEND',b''))
def rehearse():
    global expense,image,gateway
    base='servsync_expense_private.'
    owner=f"set role authenticated; set request.jwt.claim.sub='{uid(1)}';"
    # Foundation + draft fixtures from the exact release SQL test tree.
    sql(pinned(here/'private-job-expenses-foundation.sql'))
    sql(pinned(here/'planning-expenses-validation.sql').split('create temporary table before_acl')[0]+'commit;')
    stages=['private-job-expenses','planning-expenses','job-expense-receipt-no-store','expense-enrollment-lifecycle']
    parts=[pinned(review/('servsync-'+k+'.sql')) for k in stages]
    whole='\n'.join(parts)
    assert whole.count('\nbegin;')==3 and whole.count('\ncommit;')==3
    sql('begin;\n'+whole.replace('\nbegin;','').replace('\ncommit;','')+'\ncommit;')
    assert sql(f"select count(*) from {base}enrollment;")=='0'
    assert sql("""select count(*) from pg_proc where pronamespace='public'::regnamespace
      and proname ~ '^servsync_(set_)?job_expense_' and prosecdef and has_function_privilege('authenticated',oid,'execute')
      and not has_function_privilege('anon',oid,'execute')""")=='6'
    assert sql(owner+"select servsync_job_expense_view('access',uid(10))->>'kind'")=='unavailable'
    check('four guarded stages in one transaction, six public RPCs, no default enrollment')
    sql("create function public.fixture_context()"+pinned(here/"expense_lifecycle.py").split("create function public.fixture_context()")[1].split('end $$;')[0]+"end $$;")
    sql(f"insert into {base}enrollment(contractor_id,state) values(uid(10),'active');"+owner+
        "select servsync_set_job_expense_tech(uid(200),uid(31),true);")
    photos=[png(bytes(x)) for x in ((255,0,0),(0,0,255))]
    def submit(i):
        return (f"servsync_job_expense_submit('job',uid(200),uid({911+i}),{[1234,641][i]},"
                f"'2026-12-14','Materials','Fictional','image/png','{base64.b64encode(photos[i]).decode()}')")
    for i in (0,1): sql(owner+"select "+submit(i)+";")
    a,b=sql(f"select id from {base}entries order by request_id").splitlines()
    digest=lambda x:hashlib.sha256(x).hexdigest()
    def hashes(db):
        return dict(x.split('|') for x in db(f"select entry_id,encode(sha256(data),'hex') from {base}receipts").splitlines())
    both={a:digest(photos[0]),b:digest(photos[1])}
    keep={b:both[b]}
    assert hashes(sql)==both and len(set(both.values()))==2
    tables=['inspections','estimates','contractor_work_drafts','invoices',base+'entries',base+'assignments']
    def fp(db):
        return db(''.join(f"select md5(jsonb_agg(to_jsonb(t) order by to_jsonb(t))::text) from {t} t;" for t in tables))
    initial=fp(sql)
    args=['-U','postgres','-p','55483','-h',td]
    state=f"select state from {base}enrollment where contractor_id=uid(10);"
    freeze=f"update {base}enrollment set state='off' where contractor_id=uid(10) and state='active';"
    journal=f"select count(*) from {base}decisions;"
    def reject(db,expr,code='insufficient_privilege',prefix=owner):
        db(prefix+f"do $$begin begin perform {expr};exception when {code} then return;end;raise exception 'unexpected success';end $$;")
    def frozen(db):
        assert db(state)=='active' and fp(db)==initial
        reject(db,"servsync_job_expense_techs(uid(200))")
        reject(db,"servsync_set_job_expense_tech(uid(200),uid(31),false)")
        reject(db,f"servsync_job_expense_void('job',uid(200),'{b}')")
        for actor in [1,4,8,2]:
            prefix=owner.replace(uid(1),uid(actor))
            assert db(prefix+"select servsync_job_expense_view('access',uid(10))->>'kind';")=='unavailable'
            assert db(prefix+"select servsync_job_expense_view('job',uid(200))->>'kind';")=='unavailable'
            reject(db,"servsync_job_expense_submit('job',uid(200),uid(917),10,'2026-12-14','Materials','Test',null,null)",prefix=prefix)
            for x in [a,b]:reject(db,f"servsync_job_expense_receipt('job',uid(200),'{x}')",prefix=prefix)
    for i,x in enumerate([a,b]):
        got=sql(owner+f"select servsync_job_expense_receipt('job',uid(200),'{x}')->>'base64';")
        assert base64.b64decode(got)==photos[i]
    assert sql(state)=='active'

    sql((review/'servsync-expense-restart-review.sql').read_text())
    frozen(sql)
    def action(name,ticket,cases='[]',boot='pg_postmaster_start_time()',company=10):
        return f"{base}{name}_restart(uid({company}),uid({ticket}),{boot},'{cases}'::jsonb)"
    def run(expr):sql("select "+expr)
    def invalid(expr):reject(sql,expr,'raise_exception','')
    for name in ['review','reopen']:
        reject(sql,action(name,920))
        invalid(action(name,920,company=20))
    invalid(action('reopen',920))
    run(action('review',920))
    frozen(sql)
    invalid(action('reopen',921))
    run(action('reopen',920))
    invalid(action('reopen',920))
    old=sql("select pg_postmaster_start_time()")
    assert sql(owner+"select servsync_job_expense_view('job',uid(200))->>'costs_cents'")=='1875'
    check('install paused, app operator denied, missing, wrong and repeated tickets denied')
    # Real local startup change without rewinding data.
    cmd(*ctl,'-m','fast','-l','/dev/null','restart')
    assert sql('show listen_addresses')=='' and sql('select pg_postmaster_start_time()')!=old
    frozen(sql)
    invalid(action('review',921,boot=f"'{old}'"))
    reject(sql,action('review',920),'unique_violation','')
    assert hashes(sql)==both
    expense=a
    gateway=sp.Popen([gateway_bin],cwd=td,stdout=sp.DEVNULL,stderr=sp.DEVNULL,
       env={**env,'PGRST_DB_URI':f'postgresql://postgres@/postgres?host={td}&port=55483',
            'PGRST_SERVER_UNIX_SOCKET':td+'/http','PGRST_DB_POOL':'1','PGRST_DB_ANON_ROLE':'authenticated',
            'PGRST_DB_PRE_REQUEST':'public.fixture_context','PGRST_LOG_LEVEL':'crit'})
    for _ in range(100):
        try:
            if post(1,'job',200,True)[0]==200:break
        except (OSError,ValueError):pass
        time.sleep(.1)
    else:raise RuntimeError('gateway')
    def unavailable():
        for actor in [1,4,8,2]:
            assert post(actor,'job',200,True)[2]=={'kind':'unavailable'}
            denied(actor,'job',200)
    for expense in [b,a]:unavailable()

    log=Path(td)/'isolated-register.json'
    log.write_text(json.dumps([dict(case_id=uid(915),action='remove_receipt',subject=a,review_at=None)]))
    cases=log.read_text()
    invalid(action('review',921,cases))
    sql(freeze)
    invalid(action('review',921))
    remove=f"{base}resolve_case(uid(915),uid(10),'remove_receipt','{a}')"
    run(remove)
    run(remove)
    assert hashes(sql)==keep and sql(journal)=='1' and fp(sql)==initial
    sql(f"update {base}enrollment set state='active' where contractor_id=uid(10) and state='off'")
    frozen(sql)
    invalid(action('review',921))
    invalid(action('review',921,cases.replace(a,b)))
    invalid(action('review',921,cases.replace('remove_receipt','hold')))
    run(action('review',921,cases))
    invalid(action('reopen',922,cases))
    invalid(action('reopen',921))
    for expense in [b,a]:unavailable()
    run(action('reopen',921,cases))
    for actor in [1,4,8]:denied(actor,'job',200)
    expense=b;image=photos[1]
    for actor in [1,4,8]:allowed(actor,'job',200)
    for actor in [0,2,3,5,6,7,9,99]:denied(actor,'job',200)
    reject(sql,submit(0),'invalid_parameter_value')
    sql(owner+'select '+submit(1))
    assert post(2,'job',200,True)[2]=={'kind':'capture'}
    assert fp(sql)==initial and hashes(sql)==keep
    check('real restart denies all six RPCs, independent case list, receipt removed once, no resurrection, retained bytes/no-store, jobs unchanged')
    # Disposable local replica only. No remote URI, replication slot, or hosted backup.
    replica=td+'/standby'
    cmd(pg/'pg_basebackup',*args,'-D',replica,'-R','-X','stream','--no-slot','-c','fast')
    standctl=[pg/'pg_ctl','-D',replica,'-w']
    cmd(*standctl,'-l','/dev/null','-o',f"-c listen_addresses='' -c log_statement=none -c log_min_messages=panic -p 55484 -k {td}",'start')
    try:
        def other(q):
            return cmd(pg/'psql','-XqAt','-U','postgres','-p','55484','-h',td,'-d','postgres','-v','ON_ERROR_STOP=1',body=q)
        assert other('select pg_is_in_recovery()')=='t'
        assert other(owner+"select servsync_job_expense_view('job',uid(200))->>'kind'")=='unavailable'
        assert other('select pg_postmaster_start_time()')!=sql('select pg_postmaster_start_time()')
        cmd(*standctl,'promote')
        assert other('select pg_is_in_recovery()')=='f'
        frozen(other)
        assert hashes(other)==keep
        other('select '+action('review',922,cases))
        frozen(other)
        other('select '+action('reopen',922,cases))
        assert other(owner+"select servsync_job_expense_view('job',uid(200))->>'costs_cents'")=='1875'
        check('standby then local promotion denies until separate primary review, retained bytes and Work fingerprints matched')
    finally:
        cmd(*standctl,'-m','fast','stop')

with tempfile.TemporaryDirectory(prefix="ss-rc-", dir="/tmp") as td:
    data = td + "/pg"
    cmd(pg / "initdb", "-D", data, "-U", "postgres", "--no-locale", "-E", "UTF8")
    ctl = [pg / "pg_ctl", "-D", data, "-w"]
    cmd(
        *ctl,
        "-l",
        "/dev/null",
        "-o",
        f"-c listen_addresses='' -c log_statement=none -c log_min_error_statement=panic -c log_min_messages=panic -p 55483 -k {td}",
        "start",
    )
    gateway = None
    try:
        assert sql("show listen_addresses;") == ""
        print(sql("show server_version;"), cmd(gateway_bin, "--version"))
        rehearse()
    finally:
        if gateway and gateway.poll() == None:
            gateway.terminate()
            gateway.wait(timeout=10)
        cmd(*ctl, "-m", "fast", "stop")
