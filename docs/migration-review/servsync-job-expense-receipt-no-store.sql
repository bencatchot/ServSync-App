-- REVIEW ONLY · Receipt response cache directive. Standalone after the planning ledger. Do not edit either earlier migration.
-- Base PR #610 6b016bc31cd93a94e8d591e61a4acd0b193a1e6b. No deployment authorization.
begin;
set local lock_timeout = '4s';
do $guard$
declare f pg_catalog.pg_proc%rowtype;
begin
  select * into strict f from pg_catalog.pg_proc
    where oid = 'public.servsync_job_expense_receipt(text,uuid,uuid)'::regprocedure;
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(f.prosrc,'UTF8')),'hex') <> '26828afc2dedd2fe176e00f2d72556876d401bc24dca9e1232be66a035e7159f'
     or f.proowner <> 'postgres'::regrole or not f.prosecdef or f.provolatile <> 's'
     or f.prolang <> (select oid from pg_catalog.pg_language where lanname='plpgsql')
     or f.proconfig is distinct from array['search_path=""']::text[]
     or f.prorettype <> 'jsonb'::regtype or f.proretset
     or not has_function_privilege('authenticated',f.oid,'execute')
     or has_function_privilege('anon',f.oid,'execute')
  then raise exception 'Unexpected receipt RPC baseline, aborting'; end if;
end $guard$;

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
  -- This response contains the receipt itself. Keep other PostgREST headers.
  perform pg_catalog.set_config('response.headers', (
    coalesce(nullif(pg_catalog.current_setting('response.headers',true),'')::jsonb, '[]'::jsonb)
      || '[{"Cache-Control":"private, no-store"}]'::jsonb
  )::text, true);
  return response;
end $$;

do $check$
begin
  if (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_catalog.pg_proc
      where oid='public.servsync_job_expense_receipt(text,uuid,uuid)'::regprocedure)
      is distinct from '3dcf3ca64d25800c40c8dd1a1c4f84406b10b6ab7c5ea46dabf46d0adbc15504'
  then raise exception 'Receipt RPC postcondition failed'; end if;
end $check$;
commit;
