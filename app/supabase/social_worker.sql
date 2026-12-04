-- =====================================================================================
-- Social worker accounts: MSW / LCSW (client request, 2026-12-04).
-- Run in Supabase: Dashboard → SQL Editor → New query → paste this whole file → Run.
-- Safe to re-run. The same changes are folded into platform_schema.sql.
--
-- A social worker (role 'socialworker') advocates for families in their network who need
-- care. Same privileges as a family:
--   · one free care request every 14 days (family_post_cooldown_days)
--   · 10 free caregiver contacts per request (+ paid contact packs)
--   · search and message caregivers
-- The one difference: they must upload proof of their credential before they can post or
-- contact caregivers:
--   · MSW  (Master of Social Work)                 → a copy of the college degree ('degree')
--   · LCSW (Licensed Clinical Social Worker)       → a copy of the license to practice ('license')
-- Their posts have kind 'socialworker' and read as care requests everywhere.
-- =====================================================================================

-- ---------- Profile table ----------
create table if not exists public.social_worker_profiles (
  user_id        uuid primary key references public.profiles(id) on delete cascade,
  credential     text not null default 'MSW' check (credential in ('MSW','LCSW')),
  license_number text check (char_length(license_number) <= 40),
  organization   text check (char_length(organization) <= 140),   -- employer / agency / hospital (optional)
  verification   text not null default 'unverified' check (verification in ('unverified','pending','verified','rejected')),
  updated_at     timestamptz not null default now()
);
alter table public.social_worker_profiles enable row level security;
drop policy if exists "sw read" on public.social_worker_profiles;
drop policy if exists "sw write" on public.social_worker_profiles;
drop policy if exists "sw insert" on public.social_worker_profiles;
create policy "sw read" on public.social_worker_profiles for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "sw write" on public.social_worker_profiles for update to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
create policy "sw insert" on public.social_worker_profiles for insert to authenticated with check (user_id = auth.uid() and public.has_role('socialworker'));
grant select, insert, update, delete on public.social_worker_profiles to authenticated;

-- can't self-verify (same guard as the other profile tables)
drop trigger if exists guard_sw on public.social_worker_profiles;
create trigger guard_sw before update on public.social_worker_profiles for each row execute function public.guard_verification();

-- ---------- Posts and documents accept the new kinds ----------
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check check (kind in ('family','agency','socialworker'));

alter table public.verification_documents drop constraint if exists verification_documents_doc_type_check;
alter table public.verification_documents add constraint verification_documents_doc_type_check
  check (doc_type in ('gov_id','library_card','license','reference','business','degree'));

-- ---------- Cooldown log: one row per member per posting role ----------
-- (a member with both a family and a social worker portal gets a separate 14 days for each)
alter table public.family_post_log add column if not exists kind text not null default 'family';
alter table public.family_post_log drop constraint if exists family_post_log_kind_check;
alter table public.family_post_log add constraint family_post_log_kind_check check (kind in ('family','socialworker'));
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'family_post_log_pkey'
              and conrelid = 'public.family_post_log'::regclass and array_length(conkey, 1) = 1) then
    alter table public.family_post_log drop constraint family_post_log_pkey;
    alter table public.family_post_log add constraint family_post_log_pkey primary key (user_id, kind);
  end if;
end $$;

-- =====================================================================================
-- Functions that know about roles
-- =====================================================================================

-- "Needs care" roles: post requests, use contacts, search and message caregivers.
create or replace function public.is_requester_role(r text) returns boolean
language sql immutable set search_path = public as
$$ select r in ('family','socialworker') $$;

-- A social worker can post / contact once their degree or license is uploaded (in review or approved).
create or replace function public.sw_ready(uid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from social_worker_profiles where user_id = uid and verification in ('pending','verified'))
      and exists (select 1 from verification_documents where user_id = uid and doc_type in ('degree','license') and status in ('pending','approved')) $$;

-- New auth user → profile + role profile. Role comes from sign-up metadata; never admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as
$$
declare r text := coalesce(new.raw_user_meta_data->>'role', 'family');
        cred text := upper(coalesce(new.raw_user_meta_data->>'credential', 'MSW'));
begin
  if r not in ('caregiver','family','agency','socialworker') then r := 'family'; end if;
  insert into profiles (id, full_name, roles) values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''), array[r])
  on conflict (id) do nothing;
  if r = 'caregiver' then
    insert into caregiver_profiles (user_id, trial_ends_at) values (new.id, now() + make_interval(days => setting_int('caregiver_trial_days')))
    on conflict do nothing;
  elsif r = 'agency' then
    insert into agency_profiles (user_id, business_name) values (new.id, coalesce(new.raw_user_meta_data->>'business_name',''))
    on conflict do nothing;
  elsif r = 'socialworker' then
    insert into social_worker_profiles (user_id, credential, organization)
    values (new.id, case when cred = 'LCSW' then 'LCSW' else 'MSW' end, nullif(left(trim(coalesce(new.raw_user_meta_data->>'organization','')), 140), ''))
    on conflict do nothing;
  else
    insert into family_profiles (user_id) values (new.id) on conflict do nothing;
  end if;
  perform push_notification(new.id, 'welcome', 'Welcome to Karing4Life',
    case when r = 'socialworker' then 'Upload your degree or license to start posting for families.' else 'Finish your profile to get started.' end, '/portal');
  return new;
end $$;

-- Post edits: family / social worker requests follow the same 14-day rules.
create or replace function public.guard_post_update() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if public.is_admin() or auth.uid() is null then new.updated_at := now(); return new; end if;
  new.author_id := old.author_id; new.kind := old.kind; new.created_at := old.created_at;
  new.expires_at := old.expires_at; new.edit_count := old.edit_count; new.flagged := old.flagged;
  if old.status = 'hidden' then new.status := 'hidden'; end if;
  if new.status = 'hidden' then new.status := old.status; end if;
  if (new.title, new.body, new.region_key, new.care_types, new.schedule, new.recipient, new.duration, new.town, new.hours_per_week, new.start_date, new.pay_range)
     is distinct from (old.title, old.body, old.region_key, old.care_types, old.schedule, old.recipient, old.duration, old.town, old.hours_per_week, old.start_date, old.pay_range) then
    if is_requester_role(old.kind) and old.expires_at < now() then
      raise exception 'This post''s 14-day window has ended, so it can no longer be edited.' using errcode = 'P0001';
    end if;
    if is_requester_role(old.kind) and new.region_key <> old.region_key then
      raise exception 'The region of a post can''t be changed. Close it and post again in the new region.' using errcode = 'P0001';
    end if;
    new.edit_count := old.edit_count + 1;
    if new.edit_count >= setting_int('post_edit_flag_after') then new.flagged := true; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- New open post → notify caregivers who can see that region.
create or replace function public.on_post_created() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  insert into notifications (user_id, kind, title, body, link)
  select p.id, 'post', 'New ' || (case when new.kind = 'agency' then 'job post' else 'care request' end) || ' in ' || r.name,
         new.title, '/portal/caregiver/posts/' || new.id::text
    from profiles p join regions r on r.key = new.region_key
   where 'caregiver' = any(p.roles) and p.status = 'active' and p.id <> new.author_id
     and new.region_key = any(public.access_regions(p.id, 'caregiver'))
     and coalesce((p.settings->>'email_posts')::boolean, true);
  return new;
end $$;

-- Member removes their last pending document → their status leaves "In review".
create or replace function public.on_verification_doc_deleted() returns trigger
language plpgsql security definer set search_path = public as
$$
declare back_to text;
begin
  if exists (select 1 from verification_documents where user_id = old.user_id and status = 'pending') then return old; end if;
  back_to := case when exists (select 1 from verification_documents where user_id = old.user_id and status = 'rejected') then 'rejected' else 'unverified' end;
  perform set_config('k4l.system', 'on', true);
  update caregiver_profiles     set verification = back_to where user_id = old.user_id and verification = 'pending';
  update agency_profiles        set verification = back_to where user_id = old.user_id and verification = 'pending';
  update family_profiles        set verification = back_to where user_id = old.user_id and verification = 'pending';
  update social_worker_profiles set verification = back_to where user_id = old.user_id and verification = 'pending';
  perform set_config('k4l.system', '', true);
  return old;
end $$;

-- Families and social workers: 1 free post every 14 days. Agencies: unlimited, in regions they pay for.
create or replace function public.create_post(p jsonb) returns uuid
language plpgsql security definer set search_path = public as
$$
declare as_role text := p->>'as'; last_post timestamptz; new_id uuid; cool int := setting_int('family_post_cooldown_days');
begin
  if auth.uid() is null then raise exception 'Please sign in first.' using errcode = 'P0001'; end if;
  if as_role not in ('family','agency','socialworker') or not has_role(as_role) then raise exception 'Your account can''t create this kind of post.' using errcode = 'P0001'; end if;
  if as_role = 'socialworker' and not sw_ready(auth.uid()) then
    raise exception 'Upload a copy of your degree or license (Verification) before posting a request.' using errcode = 'P0001';
  end if;
  if is_requester_role(as_role) then
    -- the log survives deleted posts, so deleting a request doesn't reset the cooldown
    select greatest((select max(created_at) from posts where author_id = auth.uid() and kind = as_role),
                    (select last_post_at from family_post_log where user_id = auth.uid() and kind = as_role))
      into last_post;
    if last_post is not null and last_post > now() - make_interval(days => cool) then
      raise exception 'You can post once every % days. Your next free post opens on %.', cool, to_char(last_post + make_interval(days => cool), 'FMMonth FMDD') using errcode = 'P0001';
    end if;
  else
    if not ((p->>'region_key') = any(access_regions(auth.uid(), 'agency'))) then
      raise exception 'Subscribe to this region to post jobs in it.' using errcode = 'P0001';
    end if;
  end if;
  insert into posts (author_id, kind, title, body, region_key, town, care_types, recipient, duration, schedule, hours_per_week, start_date, pay_range, expires_at)
  values (auth.uid(), as_role, trim(p->>'title'), trim(p->>'body'), p->>'region_key', nullif(trim(p->>'town'),''),
          coalesce(array(select jsonb_array_elements_text(p->'care_types')), '{}'),
          nullif(p->>'recipient',''), nullif(p->>'duration',''), coalesce(p->'schedule','{}'),
          nullif(p->>'hours_per_week','')::int, nullif(p->>'start_date','')::date, nullif(trim(p->>'pay_range'),''),
          case when is_requester_role(as_role) then now() + make_interval(days => cool) else now() + interval '60 days' end)
  returning id into new_id;
  if is_requester_role(as_role) then
    insert into contact_quotas (post_id, family_id, free_limit) values (new_id, auth.uid(), setting_int('free_contacts_per_post'));
    insert into family_post_log (user_id, kind, last_post_at) values (auth.uid(), as_role, now())
    on conflict (user_id, kind) do update set last_post_at = excluded.last_post_at;
  end if;
  return new_id;
end $$;

-- Start (or reopen) a conversation and send the first message.
--  caregiver → family/social worker/agency post: free, needs region access for that post's region
--  family or social worker → caregiver: uses 1 of the post's contacts (10 free + packs)
--  agency → caregiver: unlimited, caregiver must serve one of the agency's regions
create or replace function public.start_conversation(p_as text, p_other uuid, p_post uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); other_role text; pst posts; q contact_quotas; cid uuid; is_new boolean := false; n int; counted boolean := false;
begin
  if me is null then raise exception 'Please sign in first.' using errcode = 'P0001'; end if;
  if p_other = me then raise exception 'You can''t message yourself.' using errcode = 'P0001'; end if;
  if not has_role(p_as) then raise exception 'Your account doesn''t have access to this portal.' using errcode = 'P0001'; end if;
  if coalesce(char_length(trim(p_body)),0) = 0 then raise exception 'Write a message first.' using errcode = 'P0001'; end if;
  if is_blocked_between(me, p_other) then raise exception 'You can''t message this member.' using errcode = 'P0001'; end if;
  if not exists (select 1 from profiles where id = p_other and status = 'active') then raise exception 'This member isn''t available.' using errcode = 'P0001'; end if;

  if p_as = 'caregiver' then
    select * into pst from posts where id = p_post;
    if pst.id is null or pst.status <> 'open' then raise exception 'This post is no longer open.' using errcode = 'P0001'; end if;
    if pst.author_id <> p_other then raise exception 'That post belongs to someone else.' using errcode = 'P0001'; end if;
    if not (pst.region_key = any(access_regions(me, 'caregiver'))) then
      raise exception 'Unlock this region to reply to posts in it.' using errcode = 'P0001'; end if;
    other_role := pst.kind;
  elsif is_requester_role(p_as) then
    if p_as = 'socialworker' and not sw_ready(me) then
      raise exception 'Upload a copy of your degree or license (Verification) before contacting caregivers.' using errcode = 'P0001'; end if;
    if not exists (select 1 from profiles where id = p_other and 'caregiver' = any(roles)) then
      raise exception '% can message caregivers only.', case when p_as = 'family' then 'Families' else 'Social workers' end using errcode = 'P0001'; end if;
    other_role := 'caregiver';
  elsif p_as = 'agency' then
    if not exists (select 1 from caregiver_profiles where user_id = p_other and service_regions && access_regions(me, 'agency')) then
      raise exception 'This caregiver doesn''t work in any of your subscribed regions.' using errcode = 'P0001'; end if;
    other_role := 'caregiver';
  else
    raise exception 'Not allowed.' using errcode = 'P0001';
  end if;

  select id into cid from conversations
   where (user_a = me and role_a = p_as and user_b = p_other and role_b = other_role)
      or (user_b = me and role_b = p_as and user_a = p_other and role_a = other_role);

  if cid is null then
    select count(*) into n from conversations where user_a = me and created_at > now() - interval '1 day';
    if n >= setting_int('new_chats_per_day') then
      raise exception 'You''ve started a lot of conversations today. Please try again tomorrow.' using errcode = 'P0001'; end if;
    if is_requester_role(p_as) then
      select * into pst from posts where id = p_post and author_id = me and kind = p_as;
      if pst.id is null then raise exception 'Choose one of your care requests to contact caregivers from.' using errcode = 'P0001'; end if;
      if pst.status <> 'open' or pst.expires_at < now() then raise exception 'That request has closed. Post a new one to contact more caregivers.' using errcode = 'P0001'; end if;
      select * into q from contact_quotas where post_id = pst.id for update;
      if q.post_id is null then
        insert into contact_quotas (post_id, family_id, free_limit) values (pst.id, me, setting_int('free_contacts_per_post')) returning * into q;
      end if;
      if q.used >= q.free_limit + q.extra then
        raise exception 'QUOTA: You''ve used all % contacts for this request. Add 10 more contacts to keep reaching out.', q.free_limit + q.extra using errcode = 'P0001';
      end if;
      update contact_quotas set used = used + 1 where post_id = pst.id;
      counted := true;
    end if;
    insert into conversations (user_a, role_a, user_b, role_b, post_id, counted, b_read_at)
    values (me, p_as, p_other, other_role, p_post, counted, 'epoch') returning id into cid;
    is_new := true;
  end if;

  insert into messages (conversation_id, sender_id, body) values (cid, me, trim(p_body));
  return cid;
end $$;

-- Display info for other members (see platform_schema.sql). Social workers are professionals,
-- shown by full name like caregivers, but never with a town.
create or replace function public.member_cards(ids uuid[]) returns table (
  id uuid, full_name text, short_name text, avatar_url text, town text, business_name text, logo_url text)
language sql stable security definer set search_path = public as
$$
  with me as (select auth.uid() as uid, public.is_admin() as adm,
                     public.has_role('family') or public.has_role('agency') or public.has_role('socialworker') as searcher,
                     case when public.has_role('caregiver') then public.access_regions(auth.uid(), 'caregiver') else '{}'::text[] end as regs)
  select p.id,
         case when p.id = me.uid or me.adm or 'caregiver' = any(p.roles) or 'agency' = any(p.roles) or 'socialworker' = any(p.roles) then p.full_name end,
         public.short_name(p.full_name),
         p.avatar_url,
         case when p.id = me.uid or me.adm or 'caregiver' = any(p.roles) or 'agency' = any(p.roles) then p.town end,
         a.business_name, a.logo_url
    from profiles p cross join me
    left join agency_profiles a on a.user_id = p.id
   where me.uid is not null and p.id = any(ids) and (
         p.id = me.uid or me.adm
      or exists (select 1 from conversations c where (c.user_a = me.uid and c.user_b = p.id) or (c.user_b = me.uid and c.user_a = p.id))
      or exists (select 1 from posts po where po.author_id = p.id and po.status = 'open' and po.region_key = any(me.regs))
      or ('caregiver' = any(p.roles) and me.searcher)
      or ('agency' = any(p.roles) and public.has_role_any()))
$$;
revoke all on function public.member_cards(uuid[]) from public, anon;
grant execute on function public.member_cards(uuid[]) to authenticated;

-- Caregiver search: families, social workers, agencies and admins.
create or replace function public.search_caregivers(f jsonb default '{}') returns table (
  user_id uuid, full_name text, avatar_url text, town text, headline text, bio text, credential text,
  care_types text[], recipients text[], durations text[], schedule jsonb, languages text[], years_exp int,
  rate_min numeric, has_car boolean, availability text, service_regions text[], verification text,
  member_since timestamptz, saved boolean)
language plpgsql stable security definer set search_path = public as
$$
#variable_conflict use_column
declare care text[] := array(select jsonb_array_elements_text(coalesce(f->'care','[]')));
        regs text[] := array(select jsonb_array_elements_text(coalesce(f->'regions','[]')));
        recip text := nullif(f->>'recipient',''); dur text := nullif(f->>'duration','');
        avail text := nullif(f->>'availability',''); q text := nullif(trim(f->>'q'),'');
        sched jsonb := coalesce(f->'schedule','{}'); only_verified boolean := coalesce((f->>'verified')::boolean,false);
        only_saved boolean := coalesce((f->>'saved')::boolean,false);
        fid uuid := nullif(f->>'id','')::uuid;
begin
  if auth.uid() is null or not (has_role('family') or has_role('socialworker') or has_role('agency') or is_admin()) then
    raise exception 'Search is for family, social worker, agency and admin accounts.' using errcode = 'P0001'; end if;
  return query
  select c.user_id, p.full_name, p.avatar_url, p.town, c.headline, c.bio, c.credential, c.care_types, c.recipients, c.durations,
         c.schedule, c.languages, c.years_exp, c.rate_min, c.has_car, c.availability, c.service_regions, c.verification, p.created_at,
         exists (select 1 from saved_caregivers s where s.user_id = auth.uid() and s.caregiver_id = c.user_id)
    from caregiver_profiles c join profiles p on p.id = c.user_id
   where p.status = 'active' and (p.onboarded or fid is not null) and (p.id <> auth.uid() or fid is not null)
     and (fid is null or c.user_id = fid)
     and not is_blocked_between(auth.uid(), p.id)
     and (cardinality(care) = 0 or c.care_types && care)
     and (cardinality(regs) = 0 or c.service_regions && regs)
     and (recip is null or recip = any(c.recipients))
     and (dur is null or dur = any(c.durations))
     and (avail is null or c.availability = avail)
     and (not only_verified or c.verification = 'verified')
     and (not only_saved or exists (select 1 from saved_caregivers s where s.user_id = auth.uid() and s.caregiver_id = c.user_id))
     and (q is null or p.full_name ilike '%'||q||'%' or c.headline ilike '%'||q||'%' or c.bio ilike '%'||q||'%' or p.town ilike '%'||q||'%')
     and not exists (
       select 1 from jsonb_each(sched) sc(slot, days), jsonb_array_elements_text(sc.days) dd(val)
        where not coalesce(c.schedule->sc.slot, '[]'::jsonb) @> to_jsonb(dd.val::int))
   order by (c.verification = 'verified') desc, (c.availability = 'available') desc, p.last_seen_at desc nulls last, p.created_at desc
   limit 200;
end $$;

-- ---------- Admin ----------
create or replace function public.admin_users(f jsonb default '{}') returns table (
  id uuid, email text, full_name text, roles text[], status text, town text, region_key text, created_at timestamptz,
  last_seen_at timestamptz, verification text, business_name text, onboarded boolean)
language plpgsql stable security definer set search_path = public, auth as
$$
#variable_conflict use_column
declare q text := nullif(trim(f->>'q'),''); r text := nullif(f->>'role',''); s text := nullif(f->>'status','');
begin
  if not is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
  select p.id, u.email::text, p.full_name, p.roles, p.status, p.town, p.region_key, p.created_at, p.last_seen_at,
         coalesce(c.verification, a.verification, sw.verification, fm.verification), coalesce(a.business_name, sw.organization), p.onboarded
    from profiles p join auth.users u on u.id = p.id
    left join caregiver_profiles c on c.user_id = p.id left join agency_profiles a on a.user_id = p.id
    left join family_profiles fm on fm.user_id = p.id left join social_worker_profiles sw on sw.user_id = p.id
   where (q is null or p.full_name ilike '%'||q||'%' or u.email ilike '%'||q||'%' or a.business_name ilike '%'||q||'%' or sw.organization ilike '%'||q||'%')
     and (r is null or r = any(p.roles)) and (s is null or p.status = s)
   order by p.created_at desc limit 500;
end $$;

create or replace function public.admin_verify(uid uuid, p_kind text, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = public as
$$
begin
  if not is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  if p_decision not in ('verified','rejected') then raise exception 'Bad decision.'; end if;
  if p_kind = 'caregiver' then update caregiver_profiles set verification = p_decision where user_id = uid;
  elsif p_kind = 'agency' then update agency_profiles set verification = p_decision where user_id = uid;
  elsif p_kind = 'socialworker' then update social_worker_profiles set verification = p_decision where user_id = uid;
  else update family_profiles set verification = p_decision where user_id = uid; end if;
  update verification_documents set status = case when p_decision = 'verified' then 'approved' else 'rejected' end,
         note = coalesce(p_note, verification_documents.note), reviewed_by = auth.uid(), reviewed_at = now()
   where user_id = uid and status = 'pending';
  perform push_notification(uid, 'verification', case when p_decision = 'verified' then 'You''re verified' else 'Verification needs another look' end,
    case when p_decision = 'verified' then 'Your verified badge is now showing on your profile.' else coalesce(p_note, 'Please upload a clearer document.') end,
    '/portal/' || p_kind || '/verification');
  perform log_admin('verify_' || p_decision, p_kind, uid::text, jsonb_build_object('note', p_note));
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as
$$
declare out jsonb;
begin
  if not is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  select jsonb_build_object(
    'users', (select count(*) from profiles),
    'caregivers', (select count(*) from profiles where 'caregiver' = any(roles)),
    'families', (select count(*) from profiles where 'family' = any(roles)),
    'socialworkers', (select count(*) from profiles where 'socialworker' = any(roles)),
    'agencies', (select count(*) from profiles where 'agency' = any(roles)),
    'suspended', (select count(*) from profiles where status = 'suspended'),
    'new_7d', (select count(*) from profiles where created_at > now() - interval '7 days'),
    'open_posts', (select count(*) from posts where status = 'open'),
    'flagged_posts', (select count(*) from posts where flagged and status <> 'hidden'),
    'open_reports', (select count(*) from reports where status = 'open'),
    'new_contacts', (select count(*) from contact_messages where status = 'new'),
    'pending_verifications', (select count(*) from verification_documents where status = 'pending'),
    'active_subs', (select count(*) from region_subscriptions where status = 'active'),
    'trialing', (select count(*) from caregiver_profiles where trial_ends_at > now()),
    'mrr_cents', (select coalesce(sum(case when plan = 'caregiver' then setting_num('caregiver_region_price') else setting_num('agency_region_price') end * 100),0)::int
                    from region_subscriptions where status = 'active' and source = 'stripe'),
    'revenue_30d_cents', (select coalesce(sum(amount_cents),0) from payments where status = 'paid' and created_at > now() - interval '30 days'),
    'refunded_30d_cents', (select coalesce(sum(amount_cents),0) from payments where status = 'refunded' and created_at > now() - interval '30 days'),
    'messages_7d', (select count(*) from messages where created_at > now() - interval '7 days'),
    'signups_by_day', (select coalesce(jsonb_agg(jsonb_build_object('d', d, 'n', n) order by d), '[]') from (
        select gs::date d, (select count(*) from profiles where created_at::date = gs::date) n
          from generate_series(current_date - 29, current_date, interval '1 day') gs) x),
    'revenue_by_month', (select coalesce(jsonb_agg(jsonb_build_object('m', m, 'cents', c) order by m), '[]') from (
        select to_char(gs, 'YYYY-MM') m, (select coalesce(sum(amount_cents),0) from payments where status = 'paid' and to_char(created_at,'YYYY-MM') = to_char(gs,'YYYY-MM')) c
          from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') gs) y),
    'subs_by_region', (select coalesce(jsonb_agg(jsonb_build_object('region', r.key, 'name', r.name, 'caregivers', (select count(*) from region_subscriptions s where s.region_key = r.key and s.plan = 'caregiver' and s.status = 'active'),
        'agencies', (select count(*) from region_subscriptions s where s.region_key = r.key and s.plan = 'agency' and s.status = 'active'),
        'posts', (select count(*) from posts p where p.region_key = r.key and p.status = 'open')) order by r.sort), '[]') from regions r)
  ) into out;
  return out;
end $$;

-- ---------- Public /requests teaser: social worker requests are care requests too ----------
create or replace function public.public_request_teasers()
returns table (id uuid, region_key text, care_types text[], recipient text, duration text,
               schedule jsonb, hours_per_week int, start_date date, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.region_key, p.care_types, p.recipient, p.duration, p.schedule, p.hours_per_week, p.start_date, p.created_at
  from posts p join profiles a on a.id = p.author_id
  where p.kind in ('family','socialworker') and p.status = 'open' and p.expires_at > now() and not p.flagged and a.status = 'active'
  order by p.created_at desc
  limit 200;
$$;
revoke all on function public.public_request_teasers() from public;
grant execute on function public.public_request_teasers() to anon, authenticated;

grant execute on function public.is_requester_role(text), public.sw_ready(uuid) to authenticated;

notify pgrst, 'reload schema';
