begin;
create schema if not exists k4l_private;
revoke all on schema k4l_private from public, anon, authenticated;
create table k4l_private.holds (fingerprint bytea primary key, until_at timestamptz not null);
create table k4l_private.salt (value uuid not null default gen_random_uuid());
insert into k4l_private.salt default values;
alter table k4l_private.holds enable row level security;
alter table k4l_private.salt enable row level security;

-- Apply to every Auth provider and to changes of address. Serialize transactions
-- for a given normalized address, including simultaneous delete and signup.
create function k4l_private.email_hold() returns trigger
language plpgsql security definer set search_path = '' as $$
declare address text; fp bytea;
begin
  address := lower(btrim(case when tg_op = 'DELETE' then old.email else new.email end));
  if coalesce(address,'') <> '' then
    fp := sha256(convert_to((select value::text from k4l_private.salt) || address,'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended(encode(fp,'hex'),0));
    if tg_op = 'DELETE' then
      if old.email_confirmed_at is not null then
        insert into k4l_private.holds values (fp,clock_timestamp() + interval '168 hours')
        on conflict (fingerprint) do update set until_at = excluded.until_at;
      end if;
    elsif exists (select from k4l_private.holds where fingerprint=fp and until_at>clock_timestamp()) then
      raise exception 'Email temporarily unavailable';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger k4l_hold before insert or update of email or delete on auth.users
for each row execute function k4l_private.email_hold();

create function public.purge_email_holds() returns void
language sql security definer set search_path = '' as $$
  delete from k4l_private.holds where until_at <= now()
$$;
revoke all on function public.purge_email_holds() from public, anon, authenticated;
grant execute on function public.purge_email_holds() to service_role;

create table public.deletion_requests (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  requested_at timestamptz not null default now(),
  processing boolean not null default false
);
alter table public.deletion_requests enable row level security;
revoke all on public.deletion_requests from public, anon, authenticated;
grant select on public.deletion_requests to authenticated;
create policy read_requests on public.deletion_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create function public.set_deletion_request(withdraw boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare member uuid := auth.uid();
begin
  if member is null then raise exception 'Sign in again'; end if;
  if withdraw then
    delete from public.deletion_requests where user_id=member and not processing;
    if not found then raise exception 'Request no longer pending'; end if;
    return;
  end if;
  if public.is_admin() or not exists (
    select from jsonb_array_elements(auth.jwt()->'amr') a
    where a->>'method'='otp' and (a->>'timestamp')::bigint >= extract(epoch from now()) - 300
  ) then raise exception 'Recent email verification required'; end if;
  insert into public.deletion_requests(user_id) values (member) on conflict do nothing;
end $$;

create function k4l_private.can_delete(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(),false) or target=auth.uid() or not exists (
    select from public.profiles where id=target and not ('admin'=any(roles))
  ) then raise exception 'Deletion prohibited'; end if;
  if exists (select from public.region_subscriptions where user_id=target and source='stripe' and status<>'canceled')
  then raise exception 'Resolve billing first'; end if;
end $$;

-- A withdrawal that beats the admin click must prevent any file removal.
create function public.prepare_member_deletion(target uuid, expected timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform k4l_private.can_delete(target);
  update public.deletion_requests set processing=true
    where user_id=target and (expected is null or requested_at=expected);
  if expected is not null and not found then raise exception 'Request changed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('bucket',bucket_id,'path',name))
    from storage.objects where bucket_id in ('avatars','verification')
      and split_part(name,'/',1)=target::text), '[]'::jsonb);
end $$;

create or replace function public.admin_delete_user(uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform k4l_private.can_delete(uid);
  if exists (select from storage.objects where bucket_id in ('avatars','verification') and split_part(name,'/',1)=uid::text)
  then raise exception 'File cleanup incomplete'; end if;
  perform public.log_admin('delete_user','user',uid::text,'{}'::jsonb);
  delete from auth.users where id=uid;
  if not found then raise exception 'Member missing'; end if;
end $$;
revoke all on function public.set_deletion_request(boolean), public.prepare_member_deletion(uuid,timestamptz), public.admin_delete_user(uuid) from public, anon;
grant execute on function public.set_deletion_request(boolean), public.prepare_member_deletion(uuid,timestamptz), public.admin_delete_user(uuid) to authenticated;
commit;
