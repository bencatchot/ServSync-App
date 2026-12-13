"""Run only on a fresh local Unix socket. Requires PG_BIN and PGRST_BIN."""

from pathlib import Path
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


def metadata():
    return sql(
        """select oid,proowner,proacl,prosecdef,proconfig,provolatile,prolang,proargnames,proargtypes,prorettype
 from pg_proc where oid='public.servsync_job_expense_receipt(text,uuid,uuid)'::regprocedure;"""
    )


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
        sql(Path("tests/sql/private-job-expenses-foundation.sql").read_text())
        sql(Path("docs/migration-review/servsync-private-job-expenses.sql").read_text())
        planning = (here / "planning-expenses-validation.sql").read_text()
        foundation, tests = planning.split("\\ir private-job-expenses-validation.sql")
        sql(
            foundation.replace(
                "\\ir ../../docs/migration-review/servsync-planning-expenses.sql",
                (review / "servsync-planning-expenses.sql").read_text(),
            )
            + "commit;"
        )
        sql((review / "servsync-job-expense-receipt-no-store.sql").read_text())
        old = metadata()
        # These generated IDs and an in-memory PNG are disposable. No bearer token or live user.
        img = re.search(
            r"'image/png',\s*'([A-Za-z0-9+/=]+)'",
            Path("tests/sql/private-job-expenses-validation.sql").read_text(),
        )[1]
        image = base64.b64decode(img)
        sql(
            """create function public.fixture_context() returns void language plpgsql as $$
     declare actor int := (current_setting('request.headers')::json->>'x-fixture')::int;
     begin
      if actor between 1 and 100 then perform set_config('request.jwt.claim.sub',public.uid(actor)::text,true); end if;
      perform set_config('response.headers','[{"X-Fixture-Check":"preserved"}]',true);
     end $$;
     set role authenticated;
     select set_config('request.jwt.claim.sub',uid(1)::text,false);
     select servsync_job_expense_submit('draft',uid(400),uid(987),1250,'2026-12-11','Materials','Sample','image/png','"""
            + img
            + "');"
        )
        expense = sql("select id from servsync_expense_private.entries where draft_id=uid(400);")
        assert len(expense) == 36
        # Emulate the authenticated DB role after auth. Unix socket only, one pooled connection, no JWT infrastructure.
        gateway = sp.Popen(
            [gateway_bin],
            env={
                **env,
                "PGRST_DB_URI": f"postgresql://postgres@/postgres?host={td}&port=55483",
                "PGRST_SERVER_UNIX_SOCKET": td + "/http",
                "PGRST_DB_ANON_ROLE": "authenticated",
                "PGRST_DB_PRE_REQUEST": "public.fixture_context",
                "PGRST_LOG_LEVEL": "crit",
                "PGRST_DB_POOL": "1",
            },
            cwd=td,
            stdout=sp.DEVNULL,
            stderr=sp.DEVNULL,
        )
        for _ in range(100):
            if gateway.poll() != None:
                raise RuntimeError("PostgREST startup failed")
            if Path(td + "/http").exists():
                try:
                    if post()[0] == 200:
                        break
                except (OSError, ValueError):
                    pass
            time.sleep(0.1)
        allowed()
        owner = "set role authenticated; set request.jwt.claim.sub='" + uid(1) + "';"
        second = owner.replace(uid(1), uid(6))
        other = (
            "select servsync_job_expense_submit('draft',uid(402),uid(996),345,'2026-12-12','Materials','Synthetic','image/png','"
            + img
            + "');"
        )
        sql(second + other)
        sql((review / "servsync-expense-enrollment-lifecycle.sql").read_text())
        assert metadata() == old

        def reject(prefix, expr, err="insufficient_privilege"):
            sql(
                prefix
                + "do $$ begin begin perform "
                + expr
                + ";exception when "
                + err
                + " then return;end; raise exception 'Unexpected success';end $$;"
            )

        def access(prefix, n):
            return sql(prefix + f"select servsync_job_expense_view('access',uid({n}))->>'kind'")

        denied(1)
        assert access(owner, 10) == "unavailable"
        sql("insert into servsync_expense_private.enrollment(contractor_id,state) values(uid(10),'active')")
        assert access(owner, 10) == "access" and access(second, 20) == "unavailable"
        assert sql(second + "select servsync_job_expense_view('draft',uid(402))->>'kind'") == "unavailable"
        reject(second, other[7:-1])
        reject(second, "servsync_job_expense_techs(uid(220))")
        reject(second, "servsync_set_job_expense_tech(uid(220),uid(35),true)")
        other_id = sql("select id from servsync_expense_private.entries where contractor_id=uid(20)")
        for action in ("void", "receipt"):
            reject(second, "servsync_job_expense_" + action + "('draft',uid(402),'" + other_id + "')")
        reject(owner, "servsync_expense_private.resolve_case(uid(1),uid(10),'close_company',uid(1))")
        check(
            "enrollment default deny, previously working second company denied across six RPCs, operator unavailable"
        )
        # Run both historical suites with empty fixture ledger in a transaction.
        sql(
            "begin; delete from servsync_expense_private.receipts; delete from servsync_expense_private.entries; create temporary table before_acl as select oid,proacl from pg_proc where proname like 'servsync_job_expense_%';"
            + (here / "private-job-expenses-validation.sql").read_text()
            + tests
        )
        check("existing private and planning regression suites on gated functions")
        for actor in [1, 4, 8]:
            allowed(actor)
        for actor in [0, 2, 3, 5, 6, 7, 9, 99]:
            denied(actor)
        denied(1, "draft", 401)
        check(
            "owner office admin identical image + private, no-store and preserved other header; eight disallowed identities and wrong draft denied"
        )
        st, cc, view, _ = post(view=True)
        assert st == 200 and cc is None and "base64" not in json.dumps(view)
        check("single-connection subsequent expense summary lacks receipt data and no-store setting")

        digest = (
            "select encode(sha256(data),'hex') from servsync_expense_private.receipts where entry_id='"
            + expense
            + "';"
        )
        sql("update contractor_work_drafts set status='discarded' where id=uid(400)")
        denied(1, "draft", 400)
        assert sql(digest) == hashlib.sha256(image).hexdigest()
        sql("update contractor_work_drafts set status='active' where id=uid(400)")
        allowed(1, "draft", 400)
        check("discarded draft inaccessible, bytes unchanged and accessible on simulated reactivation")
        owner = "set role authenticated; set request.jwt.claim.sub='" + uid(1) + "';"
        retry = (
            "select servsync_job_expense_submit('draft',uid(400),uid(987),1250,'2026-12-11','Materials','Sample','image/png','"
            + img
            + "');"
        )
        sql(owner + retry)
        sql(
            """update contractor_work_drafts set status='consumed',launched_output_type='estimate',launched_estimate_id=uid(120),launched_estimate_id_snapshot=uid(120) where id=uid(400);
    insert into inspections values(uid(410),uid(10),uid(120),'in_progress');"""
        )
        allowed(4, "estimate", 120)
        denied(1, "job", 410)
        sql(
            """update estimates set status='accepted',inspection_id=uid(410) where id=uid(120);
  set role authenticated;
  select set_config('request.jwt.claim.sub',uid(1)::text,false);
  select servsync_set_job_expense_tech(uid(410),uid(31),true);"""
        )
        allowed(8, "job", 410)
        denied(2, "job", 410)
        denied(1, "job", 210)
        check(
            "linked estimate and reciprocal job allowed; one-sided job, assigned technician and unrelated job denied"
        )

        def blocked(query):
            sql(
                "do $$ begin "
                + query
                + ";raise exception 'unexpected deletion';exception when foreign_key_violation then null;end $$;"
            )

        sql(
            """create table auth.users(id uuid primary key);
    create table public.profiles(id uuid primary key references auth.users(id) on delete cascade);
    insert into auth.users select owner_user_id from public.contractor_profiles;
    insert into public.profiles select id from auth.users;
    alter table public.contractor_profiles add foreign key(owner_user_id) references public.profiles(id) on delete cascade;
    begin; delete from auth.users where id=uid(9);
    do $$ begin if exists(select from public.contractor_profiles where id=uid(30)) then raise exception 'control cascade failed';end if;end $$;rollback;"""
        )
        check(
            "mirrored two hosted cascade FKs; unencumbered synthetic auth closure removes profile and contractor in control transaction"
        )

        def restrictions():
            blocked("delete from auth.users where id=uid(1)")
            assert sql("select count(*) from auth.users where id=uid(1)") == "1"
            check("synthetic auth cascade to ledger owner blocked, no partial delete")
            for q in [
                "public.contractor_work_drafts where id=uid(400)",
                "servsync_expense_private.entries where draft_id=uid(400)",
                "public.contractor_profiles where id=uid(10)",
            ]:
                blocked("delete from " + q)

        restrictions()
        sql(
            owner
            + "do $$ begin delete from servsync_expense_private.receipts;raise exception 'unexpected';exception when insufficient_privilege then null;end $$;"
        )
        check(
            "hard delete of originating draft, entry and contractor blocked, authenticated direct receipt delete rejected"
        )

        args = ["-U", "postgres", "-p", "55483", "-h", td]
        dump = td + "/only-fake.pg"
        cmd(pg / "pg_dump", *args, "-Fc", "-f", dump, "postgres")
        cmd(pg / "createdb", *args, "restored")
        cmd(pg / "pg_restore", *args, "-e", "-d", "restored", dump)

        def restored(query):
            return cmd(pg / "psql", *args, "-XqAt", "-d", "restored", "-v", "ON_ERROR_STOP=1", body=query)

        q = """select proacl,prosecdef,proconfig,md5(prosrc) from pg_proc where oid='public.servsync_job_expense_receipt(text,uuid,uuid)'::regprocedure;
    select relname,coalesce(relacl,acldefault('r',relowner)),relrowsecurity,relforcerowsecurity from pg_class where relnamespace='servsync_expense_private'::regnamespace and relkind='r' order by relname;"""
        assert restored(q) == sql(q)
        q = (
            """begin; set local role authenticated;
  set local request.jwt.claim.sub='"""
            + uid(1)
            + """';
  select encode(sha256(decode(servsync_job_expense_receipt('job',uid(410),'"""
            + expense
            + """')->>'base64','base64')),'hex');
  select servsync_job_expense_view('job',uid(410))->>'costs_cents';
  select current_setting('response.headers');
  set local request.jwt.claim.sub='"""
            + uid(2)
            + """';
  select servsync_job_expense_view('job',uid(410))->>'kind';
  do $$ begin perform servsync_job_expense_receipt('job',uid(410),'"""
            + expense
            + """');
    raise exception 'tech allowed'; exception when insufficient_privilege then null; end $$;
  rollback;"""
        )
        values = restored(q).splitlines()
        assert (
            values[0] == hashlib.sha256(image).hexdigest()
            and values[1] == "1250"
            and "private, no-store" in values[2]
            and values[3] == "capture"
        )
        check(
            "disposable DB logical restore: linked image fingerprint, costs, no-store, ACL, RLS and assigned capture-only deny"
        )

        sql(owner + retry.replace("'draft',uid(400)", "'job',uid(410)"))
        assert sql("select count(*) from servsync_expense_private.entries where contractor_id=uid(10)") == "1"
        assert set(post(1, "job", 410, True)[2]["aliases"]) == {
            "draft:" + uid(400),
            "job:" + uid(410),
            "estimate:" + uid(120),
        }
        check("same receipt/key across conversion remains one entry with exact recovery aliases")
        sql(
            """set role authenticated;
  select set_config('request.jwt.claim.sub',uid(1)::text,false);
  select servsync_job_expense_void('job',uid(410),'"""
            + expense
            + "');"
        )
        denied(1, "job", 410)
        check("voided receipt denied")

        restrictions()
        audit = (
            "select (voided_at is not null and voided_by=uid(1)) from servsync_expense_private.entries where id='"
            + expense
            + "';"
        )
        view = owner + "select servsync_job_expense_view('job',uid(410))->>'costs_cents';"
        assert sql(digest + audit + view).splitlines() == [hashlib.sha256(image).hexdigest(), "t", "0"]
        for k, n, key, t in [("estimate", 110, 996, "estimates"), ("job", 210, 997, "inspections")]:
            assert (
                sql(
                    owner
                    + f"select servsync_job_expense_submit('{k}',uid({n}),uid({key}),345,'2026-12-12','Materials','Synthetic',null,null) is not null;"
                )
                == "t"
            )
            blocked(f"delete from public.{t} where id=uid({n})")
        check("direct estimate and job costs without receipt also prevent deletion of referenced records")

        sql(
            """do $$ begin
    set local role anon;
    begin perform public.servsync_job_expense_receipt('job',public.uid(410),public.uid(1));
      raise exception 'anon allowed'; exception when insufficient_privilege then null; end;
    reset role;
  end $$;"""
        )
        check("anonymous database role cannot execute receipt RPC")
        tech = owner.replace(uid(1), uid(2))
        attempt = (
            "select servsync_job_expense_submit('job',uid(410),uid(999),225,'2026-12-12','Materials','Synthetic','image/png','"
            + img
            + "');"
        )
        sql(tech + attempt + attempt)
        assert post(2, "job", 410, True)[2] == {"kind": "capture"}
        assert sql(view) == "225"
        reject(tech, "servsync_job_expense_void('job',uid(410),'" + expense + "')")
        reject(tech, "servsync_job_expense_techs(uid(410))")
        reject(tech.replace(uid(2), uid(3)), attempt[7:-1])
        sql("update contractor_team_members set status='inactive' where id=uid(31)")
        reject(tech, attempt[7:-1])
        assert access(tech, 10) == "unavailable"
        check("assigned tech capture-only, exact retry, unassigned and inactive blocked")

        def op(n, action, subject, extra=""):
            return f"servsync_expense_private.resolve_case(uid({n}),uid(10),'{action}',{subject}{extra})"

        freeze = op(800, "hold", "uid(10)", ",'2030-01-01Z'")
        release = op(801, "release", "uid(800)")
        remove = op(802, "remove_receipt", "'" + expense + "'")
        detach = op(803, "detach_member", "uid(2)")
        close = op(804, "close_company", "uid(1)")

        def run(fn):
            return "select " + fn + ";"

        reject("", remove, "raise_exception")
        sql(run(freeze))
        assert access(owner, 10) == "unavailable"
        reject("", remove, "raise_exception")
        reject("", op(805, "release", "uid(799)"), "raise_exception")
        reject(owner, attempt[7:-1])
        sql(run(release))
        reject("", op(806, "remove_receipt", "'" + other_id + "'"), "raise_exception")
        reject("", close, "raise_exception")
        reject("", op(807, "detach_member", "uid(4)"), "raise_exception")
        check(
            "freeze excludes read/write, hold and wrong release block purge, handover required with active staff"
        )
        # Restore before removal. Replay exact reviewed cases before admitting any traffic.
        cmd(pg / "pg_dump", *args, "-Fc", "-f", td + "/before.pg", "postgres")
        cmd(pg / "createdb", *args, "copy")
        cmd(pg / "pg_restore", *args, "-e", "-d", "copy", td + "/before.pg")

        def copy(query):
            return cmd(pg / "psql", *args, "-XqAt", "-d", "copy", "-v", "ON_ERROR_STOP=1", body=query)

        other_hash = (
            "select encode(sha256(data),'hex') from servsync_expense_private.receipts where entry_id='"
            + other_id
            + "'"
        )
        for execute in (sql, copy):
            assert execute(digest) == hashlib.sha256(image).hexdigest()
            execute(run(detach) + run(remove) + run(remove))
            assert not execute(digest)
            assert (
                execute(
                    "select count(*) from servsync_expense_private.entries where actor_id is null and amount_cents=225"
                )
                == "1"
            )
            assert (
                execute("select count(*) from servsync_expense_private.assignments where member_id=uid(31)")
                == "0"
            )
            assert (
                execute(
                    "select count(*) from servsync_expense_private.receipts r join servsync_expense_private.entries e on e.id=r.entry_id where e.contractor_id=uid(10)"
                )
                == "1"
            )
            assert (
                execute("select count(*) from servsync_expense_private.entries where voided_at is not null")
                == "1"
            )
            execute("update contractor_team_members set status='inactive' where contractor_id=uid(10)")
            execute("begin;" + run(close) + "delete from auth.users where id=uid(1);rollback;")
            assert (
                execute("select count(*) from servsync_expense_private.entries where contractor_id=uid(10)")
                == "4"
            )
            execute(run(close) + run(close))
            assert (
                execute("select count(*) from servsync_expense_private.entries where contractor_id=uid(10)")
                == "0"
            )
            assert execute("select count(*) from public.estimates where contractor_id=uid(10)") == "2"
            execute("delete from auth.users where id=uid(1);" + run(close))
            assert execute("select count(*) from contractor_profiles where id=uid(10)") == "0"
            assert execute(other_hash) == hashlib.sha256(image).hexdigest()
            assert execute("select count(*) from servsync_expense_private.decisions") == "5"
        reject("", op(804, "remove_receipt", "uid(1)"), "raise_exception")
        check(
            "departing tech minimized, one receipt removed, void history preserved, last owner closure, rollback and replay on restored DB, unrelated company intact"
        )
    finally:
        if gateway and gateway.poll() == None:
            gateway.terminate()
            gateway.wait(timeout=10)
        cmd(*ctl, "-m", "fast", "stop")
