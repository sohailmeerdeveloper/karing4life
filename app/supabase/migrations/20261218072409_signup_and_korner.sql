-- Apply after platform_schema.sql. This file does not backfill or email existing members.
begin;
create schema if not exists k4l_private;
revoke all on schema k4l_private from public, anon, authenticated;

-- A processed but skipped alert must not restart a conversation's email cooldown.
alter table public.notifications add column if not exists email_skipped boolean not null default false;

alter table public.family_profiles
  add column if not exists care_types text[] not null default '{}',
  add column if not exists recipient text check (recipient in ('Adult','Pediatric')),
  add column if not exists duration text check (duration in ('Long-term','Short-term','Fill-in'));

-- Only the account creation trigger and the first Google sign-in may provision a
-- profile. Never grant roles from arbitrary user metadata or replace existing rows.
create or replace function k4l_private.create_member(uid uuid, r text, m jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if r is null or r not in ('family','caregiver','agency','socialworker') then
    raise exception 'Choose a valid account type.';
  end if;
  insert into public.profiles (id, full_name, roles, region_key)
  values (uid, left(coalesce(m->>'full_name',''),120), array[r],
    (select key from public.regions where r='family' and key=m->>'region_key' and active));

  if r='family' then
    insert into public.family_profiles(user_id, care_types, recipient, duration)
    values (uid, array(select key from public.care_categories
                       where active and jsonb_typeof(m->'care_types')='array' and (m->'care_types') ? key order by sort),
            case when m->>'recipient' in ('Adult','Pediatric') then m->>'recipient' end,
            case when m->>'duration' in ('Long-term','Short-term','Fill-in') then m->>'duration' end);
  elsif r='caregiver' then
    insert into public.caregiver_profiles(user_id, credential, service_regions, trial_ends_at)
    values (uid, left(coalesce(m->>'credential',''),80),
            array(select key from public.regions where active and jsonb_typeof(m->'service_regions')='array'
                  and (m->'service_regions') ? key order by sort),
            now() + make_interval(days => public.setting_int('caregiver_trial_days')));
  elsif r='agency' then
    insert into public.agency_profiles(user_id, business_name)
    values (uid, left(coalesce(m->>'business_name',''),140));
  else
    insert into public.social_worker_profiles(user_id, credential, organization)
    values (uid, case when upper(m->>'credential')='LCSW' then 'LCSW' else 'MSW' end,
      nullif(left(trim(m->>'organization'),140),''));
  end if;
  perform public.push_notification(uid,'welcome','Welcome to Karing4Life',
    case when r='socialworker' then 'Upload your degree or license to start posting for families.'
         else 'Finish your profile to get started.' end, '/portal');
end $$;
revoke all on function k4l_private.create_member(uuid,text,jsonb) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r text := new.raw_user_meta_data->>'role';
begin
  -- OAuth supplies identity, but no choice of portal. Ask once on return from Google.
  if new.raw_app_meta_data->>'provider' = 'google' then return new; end if;
  if r is null or r not in ('family','caregiver','agency','socialworker') then r := 'family'; end if;
  perform k4l_private.create_member(new.id,r,new.raw_user_meta_data);
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create or replace function k4l_private.complete_google_signup(account_type text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); display_name text;
begin
  select raw_user_meta_data->>'full_name' into display_name from auth.users
    where id=uid and raw_app_meta_data->>'provider'='google' and email_confirmed_at is not null;
  if uid is null or not found or exists(select 1 from public.profiles where id=uid) then
    raise exception 'This account cannot be set up again.' using errcode='42501';
  end if;
  perform k4l_private.create_member(uid,account_type,jsonb_build_object('full_name',display_name));
end $$;
create or replace function public.complete_google_signup(account_type text) returns void
language sql security invoker set search_path = '' as $$
  select k4l_private.complete_google_signup(account_type)
$$;
grant usage on schema k4l_private to authenticated;
revoke all on function k4l_private.complete_google_signup(text), public.complete_google_signup(text) from public, anon;
grant execute on function k4l_private.complete_google_signup(text), public.complete_google_signup(text) to authenticated;

-- Cross-member notifications must be created server-side. No comment text or
-- commenter identity is copied into notifications. Do not notify on own replies.
create or replace function k4l_private.korner_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare owner_id uuid;
begin
  if auth.uid() is distinct from new.author_id then return new; end if;
  select k.author_id into owner_id from public.kk_posts k
    join public.profiles p on p.id=k.author_id
    where k.id=new.post_id and k.status<>'hidden' and p.status='active';
  if owner_id is not null and owner_id<>new.author_id then
    perform public.push_notification(owner_id,'korner','New comment on your Kommunity Korner post',
      'Open the discussion to read and reply.', '/kommunity?post=' || new.post_id::text);
  end if;
  return new;
end $$;
revoke all on function k4l_private.korner_comment() from public, anon, authenticated;
create or replace trigger korner_comment after insert on public.kk_comments
  for each row execute function k4l_private.korner_comment();

-- One row per family makes concurrent posts atomic and retains a review flag
-- even if a post is deleted. Admins may acknowledge flags, never auto-suspend.
create table if not exists public.kk_family_activity (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_post_at timestamptz not null,
  flagged_at timestamptz,
  reviewed_at timestamptz
);
alter table public.kk_family_activity enable row level security;
revoke all on public.kk_family_activity from public, anon, authenticated;
grant select, update(reviewed_at) on public.kk_family_activity to authenticated;
drop policy if exists "admin review" on public.kk_family_activity;
create policy "admin review" on public.kk_family_activity for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create or replace function k4l_private.korner_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare stamp timestamptz := clock_timestamp(); flagged timestamptz;
begin
  if auth.uid() is distinct from new.author_id or not public.has_role('family') then return new; end if;
  insert into public.kk_family_activity as activity(user_id,last_post_at) values(new.author_id,stamp)
    on conflict(user_id) do update set
      last_post_at=greatest(stamp,activity.last_post_at),
      reviewed_at=case when activity.last_post_at >= stamp-interval '10 minutes' then null else activity.reviewed_at end,
      flagged_at=case when activity.last_post_at >= stamp-interval '10 minutes'
                          and (activity.flagged_at is null or activity.reviewed_at is not null)
                      then stamp else activity.flagged_at end
    returning flagged_at into flagged;
  if flagged=stamp then
    insert into public.notifications(user_id,kind,title,body,link)
      select id,'report','Kommunity Korner activity to review',
        'A family shared multiple items within ten minutes.', '/portal/admin/kommunity'
      from public.profiles where 'admin'=any(roles) and status='active';
  end if;
  return new;
end $$;
revoke all on function k4l_private.korner_activity() from public, anon, authenticated;
create or replace trigger korner_activity after insert on public.kk_posts
  for each row execute function k4l_private.korner_activity();

notify pgrst, 'reload schema';
commit;
