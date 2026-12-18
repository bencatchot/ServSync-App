-- Sandbox only. No profile, job or ledger updates. As with the owner plan, authenticated
-- can call the function, but only a current authorized owner can get a result.
begin;
set local lock_timeout='3s';
do $guard$
begin
  if (select md5(prosrc) from pg_proc where oid='public.servsync_owner_job_plan(text,uuid,text,integer,integer,integer,integer)'::regprocedure)
      is distinct from 'c17d7cb57db6954d8c63f40070797265'
    or to_regprocedure('vault.create_secret(text,text,text,uuid)') is null
    or to_regclass('vault.decrypted_secrets') is null
    or to_regprocedure('extensions.pgp_sym_encrypt(text,text,text)') is null
    or exists(select from pg_proc where proname='servsync_owner_travel_defaults')
    or exists(select from pg_roles where rolname in ('anon','authenticated','service_role')
        and has_schema_privilege(oid,'servsync_expense_private','usage'))
    then raise exception 'Unexpected owner plan or private storage. Stop.'; end if;
end
$guard$;

create table servsync_expense_private.owner_travel_defaults(
  contractor_id uuid references public.contractor_profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete cascade,
  primary key(contractor_id,actor_id),
  revision integer not null check (revision>0),
  encrypted_base bytea,
  vault_id uuid unique,
  rate_mills integer check (rate_mills between 0 and 999999),
  check ((encrypted_base is null)=(vault_id is null) and (vault_id is null)=(rate_mills is null))
);
create index owner_travel_actor on servsync_expense_private.owner_travel_defaults(actor_id);
alter table servsync_expense_private.owner_travel_defaults enable row level security;
alter table servsync_expense_private.owner_travel_defaults force row level security;
revoke all on servsync_expense_private.owner_travel_defaults from public,anon,authenticated,service_role;

-- Delete only our own random envelope material on clear or cascade. No provider
-- or user credential goes in this table, and Vault never contains the address.
create function servsync_expense_private.forget_travel_key() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if old.vault_id is not null and (tg_op='DELETE' or new.vault_id is distinct from old.vault_id) then
    delete from vault.secrets where id=old.vault_id;
  end if;
  return null;
end$$;
revoke all on function servsync_expense_private.forget_travel_key() from public,anon,authenticated,service_role;
create trigger forget_travel_key after update of vault_id or delete on servsync_expense_private.owner_travel_defaults
  for each row execute function servsync_expense_private.forget_travel_key();

create function public.servsync_owner_travel_defaults(
  p_kind text, p_id uuid, p_action text, p_revision integer default null,
  p_base text default null, p_rate_mills integer default null
) returns jsonb language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
  actor uuid:=auth.uid();
  company uuid;
  pref servsync_expense_private.owner_travel_defaults%rowtype;
  material text;
  address text;
  rev integer;
  denied constant jsonb:='{"kind":"unavailable"}';
begin
  perform set_config('response.headers','[{"Cache-Control":"private, no-store"}]',true);
  if actor is null or p_action is null or p_action not in ('read','save','clear')
      or coalesce(public.servsync_owner_job_plan(p_kind,p_id,'read')->>'kind','') not in ('empty','plan') then
    return denied;
  end if;
  select w.contractor_id into strict company from servsync_expense_private.work_scope(p_kind,p_id) w
    join public.contractor_profiles cp on cp.id=w.contractor_id and cp.owner_user_id=actor and cp.account_status='active'
    where w.manager and servsync_expense_private.enrolled(w.contractor_id,true);
  if p_action<>'read' then
    if p_revision is null or p_revision<0 or (p_action='save' and
      (p_base is null or char_length(btrim(p_base)) not between 5 and 240 or p_base ~ '[[:cntrl:]]'
        or p_rate_mills is null or p_rate_mills not between 0 and 999999))
      or (p_action='clear' and (p_base is not null or p_rate_mills is not null)) then
      return '{"kind":"invalid"}';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('travel:'||company::text||actor::text,0));
  end if;
  select * into pref from servsync_expense_private.owner_travel_defaults
    where contractor_id=company and actor_id=actor;
  rev:=coalesce(pref.revision,0);
  if pref.vault_id is not null then
    select decrypted_secret into strict material from vault.decrypted_secrets where id=pref.vault_id;
    address:=extensions.pgp_sym_decrypt(pref.encrypted_base,material);
    if address is null then return denied; end if;
  end if;
  if p_action<>'read' and not (
    (p_action='save' and address is not distinct from btrim(p_base) and p_rate_mills is not distinct from pref.rate_mills)
    or (p_action='clear' and address is null)) then
    if p_revision<>rev then return '{"kind":"conflict"}'; end if;
    if p_action='save' then
      address:=btrim(p_base);
      if pref.vault_id is null then
        material:=encode(extensions.gen_random_bytes(32),'hex');
        pref.vault_id:=vault.create_secret(material);
      end if;
      pref.encrypted_base:=extensions.pgp_sym_encrypt(address,material,'cipher-algo=aes256');
    else
      address:=null;
      pref.vault_id:=null;
      pref.encrypted_base:=null;
    end if;
    rev:=rev+1;
    pref.rate_mills:=p_rate_mills;
    insert into servsync_expense_private.owner_travel_defaults(contractor_id,actor_id,revision,encrypted_base,vault_id,rate_mills)
      values(company,actor,rev,pref.encrypted_base,pref.vault_id,pref.rate_mills)
      on conflict(contractor_id,actor_id) do update set revision=excluded.revision,
      encrypted_base=excluded.encrypted_base,vault_id=excluded.vault_id,rate_mills=excluded.rate_mills;
  end if;
  return jsonb_build_object('kind','defaults','revision',rev,'base',address,'rateMills',pref.rate_mills);
exception when others then return denied;
end$$;
revoke all on function public.servsync_owner_travel_defaults(text,uuid,text,integer,text,integer) from public,anon,service_role;
grant execute on function public.servsync_owner_travel_defaults(text,uuid,text,integer,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
