-- =====================================================================================
-- Karing4Life: backend hardening (Milestone 2 finish)
--   1. Messages encrypted in the database (AES-256, key kept in Supabase Vault)
--   2. Row-level-security rules rewritten so they run once per query, not once per row
--   3. Indexes for every hot lookup (inbox, rate limits, admin queues, feeds)
--   4. Storage limits tightened now that photos are compressed in the browser
--   5. welcome_sent_at for the welcome email (api/welcome.js)
--
-- Run it in Supabase → SQL Editor AFTER platform_schema.sql. Safe to run more than once.
-- It is also appended to the end of platform_schema.sql, so a full re-run keeps it.
-- =====================================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists supabase_vault with schema vault;

-- ---------- 1. Message encryption ----------------------------------------------------
-- The message key is a random 256-bit secret stored in Supabase Vault (itself encrypted at
-- rest). It is created once and never leaves the database. Message text is stored only as
-- AES-256 ciphertext (OpenPGP format, with an integrity check), so table views, exports,
-- backups and anyone browsing the Table Editor see unreadable bytes. Only the two people
-- in a conversation (and admins handling a report, which is logged) get plain text, through
-- the functions below.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'k4l_message_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'k4l_message_key',
      'Karing4Life: encrypts message text. Never delete or rotate without re-encrypting messages.');
  end if;
end $$;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.msg_key() returns text
language sql stable security definer set search_path = '' as
$$ select decrypted_secret from vault.decrypted_secrets where name = 'k4l_message_key' limit 1 $$;

-- s2k-mode=1: the key is already 256 random bits, so no slow password stretching is needed.
create or replace function private.msg_enc(t text, k text) returns bytea
language sql volatile security definer set search_path = '' as
$$ select extensions.pgp_sym_encrypt(t, k, 'cipher-algo=aes256, s2k-mode=1, compress-algo=0') $$;

create or replace function private.msg_dec(b bytea, k text) returns text
language plpgsql stable security definer set search_path = '' as
$$
begin
  if b is null then return null; end if;
  return extensions.pgp_sym_decrypt(b, k);
exception when others then
  return '[This message could not be decrypted]';
end $$;

revoke all on function private.msg_key() from public, anon, authenticated;
revoke all on function private.msg_enc(text, text) from public, anon, authenticated;
revoke all on function private.msg_dec(bytea, text) from public, anon, authenticated;

alter table public.messages add column if not exists body_enc bytea;
alter table public.conversations add column if not exists last_message_enc bytea;

-- New message (BEFORE insert): validate, rate-limit, encrypt, bump the conversation, notify.
-- The plain text never reaches the table: body is blanked and only body_enc is stored.
create or replace function public.on_message() returns trigger
language plpgsql security definer set search_path = public as
$$
declare c conversations; other uuid; n int; sender_name text; sender_role text; k text; plain text;
begin
  plain := btrim(coalesce(new.body, ''));
  if char_length(plain) = 0 then raise exception 'Write a message first.' using errcode = 'P0001'; end if;
  if char_length(plain) > 4000 then raise exception 'Messages can be up to 4,000 characters.' using errcode = 'P0001'; end if;
  select * into c from conversations where id = new.conversation_id;
  if c.id is null then raise exception 'Conversation not found.' using errcode = 'P0001'; end if;
  select count(*) into n from messages where sender_id = new.sender_id and created_at > now() - interval '1 minute';
  if n >= setting_int('messages_per_minute') then
    raise exception 'You''re sending messages very quickly. Please wait a moment.' using errcode = 'P0001';
  end if;
  k := private.msg_key();
  if k is null then raise exception 'Messaging is unavailable right now. Please try again shortly.' using errcode = 'P0001'; end if;

  new.body_enc := private.msg_enc(plain, k);
  new.body := '';

  update conversations set last_message_at = new.created_at, last_message = '',
    last_message_enc = private.msg_enc(left(plain, 140), k),
    a_read_at = case when new.sender_id = user_a then new.created_at else a_read_at end,
    b_read_at = case when new.sender_id = user_b then new.created_at else b_read_at end
   where id = c.id;

  other := case when new.sender_id = c.user_a then c.user_b else c.user_a end;
  sender_role := case when new.sender_id = c.user_a then c.role_a else c.role_b end;
  select case when sender_role = 'agency' then coalesce(nullif(a.business_name,''), p.full_name)
              when sender_role in ('family') then short_name(p.full_name)
              else p.full_name end
    into sender_name
    from profiles p left join agency_profiles a on a.user_id = p.id where p.id = new.sender_id;
  -- one unread "new message" notification per conversation; it never contains the text
  if not exists (select 1 from notifications where user_id = other and kind = 'message' and read_at is null
                  and link = '/portal/' || (case when other = c.user_a then c.role_a else c.role_b end) || '/messages/' || c.id::text) then
    perform push_notification(other, 'message', 'New message from ' || coalesce(nullif(sender_name,''),'a member'),
      'Open the conversation to read it.',
      '/portal/' || (case when other = c.user_a then c.role_a else c.role_b end) || '/messages/' || c.id::text);
  end if;
  return new;
end $$;
drop trigger if exists on_message on public.messages;
create trigger on_message before insert on public.messages for each row execute function public.on_message();

-- Messages can't be edited (no update policy); make sure the ciphertext can't be swapped either.
create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as
$$ begin raise exception 'Messages can''t be edited.' using errcode = 'P0001'; end $$;
drop trigger if exists guard_message_update on public.messages;
create trigger guard_message_update before update on public.messages for each row
  when (current_user not in ('postgres', 'service_role', 'supabase_admin'))
  execute function public.guard_message_update();

-- Encrypt everything already stored, then forbid plain text from now on.
-- (the old 1–4000 character rule on body has to go first: encrypted rows keep body = '')
alter table public.messages drop constraint if exists messages_body_check;
do $$
declare k text := private.msg_key();
begin
  update public.messages set body_enc = private.msg_enc(body, k), body = '' where body <> '' or body_enc is null;
  update public.conversations set last_message_enc = private.msg_enc(last_message, k), last_message = ''
   where last_message <> '';
end $$;
update public.notifications set body = 'Open the conversation to read it.'
 where kind = 'message' and body is distinct from 'Open the conversation to read it.';

alter table public.messages drop constraint if exists messages_encrypted;
alter table public.messages add constraint messages_encrypted check (body = '' and body_enc is not null);
alter table public.conversations drop constraint if exists conversations_preview_encrypted;
alter table public.conversations add constraint conversations_preview_encrypted check (last_message = '');

-- The member's inbox, newest first, with the last-message preview decrypted.
-- p_role: only conversations where I am in that portal role (null = all).
create or replace function public.my_conversations(p_role text default null, p_limit int default 200)
returns setof jsonb
language plpgsql stable security definer set search_path = public as
$$
declare me uuid := auth.uid(); k text;
begin
  if me is null then return; end if;
  k := private.msg_key();
  return query
    select (to_jsonb(c) - 'last_message_enc') || jsonb_build_object('last_message', coalesce(private.msg_dec(c.last_message_enc, k), ''))
      from conversations c
     where (c.user_a = me and (p_role is null or c.role_a = p_role))
        or (c.user_b = me and (p_role is null or c.role_b = p_role))
     order by c.last_message_at desc
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;

-- One conversation's messages, decrypted, oldest first. p_after: only messages newer than this
-- (used when realtime says something new arrived). Admins may read a conversation only to
-- handle a report; every such read is written to admin_logs.
create or replace function public.conversation_messages(p_conv uuid, p_after timestamptz default null, p_limit int default 500)
returns table (id uuid, conversation_id uuid, sender_id uuid, body text, created_at timestamptz)
language plpgsql volatile security definer set search_path = public as
$$
#variable_conflict use_column
declare me uuid := auth.uid(); k text; member boolean;
begin
  select me in (c.user_a, c.user_b) into member from conversations c where c.id = p_conv;
  if member is null or (not member and not is_admin()) then
    raise exception 'Conversation not found.' using errcode = 'P0001';
  end if;
  if not member and p_after is null then
    perform log_admin('read_conversation', 'conversation', p_conv::text, '{}'::jsonb);
  end if;
  k := private.msg_key();
  return query
    select x.id, x.conversation_id, x.sender_id, x.body, x.created_at from (
      select m.id, m.conversation_id, m.sender_id, private.msg_dec(m.body_enc, k) as body, m.created_at
        from messages m
       where m.conversation_id = p_conv and (p_after is null or m.created_at > p_after)
       order by m.created_at desc
       limit least(greatest(coalesce(p_limit, 500), 1), 1000)) x
    order by x.created_at;
end $$;

revoke all on function public.my_conversations(text, int) from public, anon;
revoke all on function public.conversation_messages(uuid, timestamptz, int) from public, anon;
grant execute on function public.my_conversations(text, int) to authenticated;
grant execute on function public.conversation_messages(uuid, timestamptz, int) to authenticated;

-- ---------- 2. Faster row-level security -----------------------------------------------
-- auth.uid(), is_admin(), has_role(...) written bare in a policy are re-evaluated for every
-- row. Wrapped as (select ...) Postgres evaluates them once per query: same rules, far less
-- work when thousands of people are browsing. This rewrites every public policy (and our
-- storage policies) in place; running it again changes nothing.
do $$
declare
  r record; u text; w text; sqlq text;
  unwrap constant text := '\(\s*SELECT\s+((public\.)?(is_admin|has_role_any)\(\)|(public\.)?has_role\(''[a-z_]+''::text\)|auth\.uid\(\))\s+AS\s+\w+\)';
  bare   constant text := '((public\.)?(is_admin|has_role_any)\(\)|(public\.)?has_role\(''[a-z_]+''::text\)|auth\.uid\(\))';
begin
  for r in select schemaname, tablename, policyname, qual, with_check from pg_policies
            where schemaname = 'public' or (schemaname = 'storage' and policyname like 'k4l %') loop
    u := r.qual; w := r.with_check;
    if u is not null then u := regexp_replace(regexp_replace(u, unwrap, '\1', 'gi'), bare, '(select \1)', 'g'); end if;
    if w is not null then w := regexp_replace(regexp_replace(w, unwrap, '\1', 'gi'), bare, '(select \1)', 'g'); end if;
    if u is not distinct from r.qual and w is not distinct from r.with_check then continue; end if;
    sqlq := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if u is not null then sqlq := sqlq || format(' using (%s)', u); end if;
    if w is not null then sqlq := sqlq || format(' with check (%s)', w); end if;
    begin
      execute sqlq;
    exception when others then
      raise notice 'kept policy % on %.% as it was: %', r.policyname, r.schemaname, r.tablename, sqlerrm;
    end;
  end loop;
end $$;

-- ---------- 3. Indexes for hot paths ---------------------------------------------------
create index if not exists messages_sender_idx      on public.messages (sender_id, created_at desc);           -- rate limit
create index if not exists notif_unread_msg_idx     on public.notifications (user_id, link) where kind = 'message' and read_at is null;
create index if not exists notif_unread_idx         on public.notifications (user_id) where read_at is null;   -- badge counts
create index if not exists conv_post_idx            on public.conversations (post_id) where post_id is not null;
create index if not exists blocks_blocked_idx       on public.blocks (blocked_id);
create index if not exists vdocs_user_idx           on public.verification_documents (user_id, created_at desc);
create index if not exists vdocs_status_idx         on public.verification_documents (status, created_at);
create index if not exists reports_status_idx       on public.reports (status, created_at desc);
create index if not exists reports_target_idx       on public.reports (target_user_id);
create index if not exists posts_open_idx           on public.posts (status, expires_at) where status = 'open';
create index if not exists posts_kind_open_idx      on public.posts (kind, created_at desc) where status = 'open';
create index if not exists quotas_family_idx        on public.contact_quotas (family_id);
create index if not exists kk_posts_feed_idx        on public.kk_posts (status, created_at desc);
create index if not exists kk_posts_author_idx      on public.kk_posts (author_id);
create index if not exists kk_comments_post_idx     on public.kk_comments (post_id, created_at);
create index if not exists kk_comments_author_idx   on public.kk_comments (author_id);
create index if not exists admin_logs_time_idx      on public.admin_logs (created_at desc);
create index if not exists contact_msgs_status_idx  on public.contact_messages (status, created_at desc);
create index if not exists saved_cg_caregiver_idx   on public.saved_caregivers (caregiver_id);
create index if not exists subs_user_idx            on public.region_subscriptions (user_id, status);
create index if not exists payments_post_idx        on public.payments (post_id) where post_id is not null;
create index if not exists profiles_region_idx     on public.profiles (region_key) where status = 'active';
analyze public.messages, public.conversations, public.notifications, public.posts, public.profiles;

-- ---------- 4. Storage limits (photos are compressed in the browser first) -------------
-- avatars: 512 px WebP, normally 20–80 KB → 1 MB cap. verification: photos ~150–400 KB,
-- PDFs pass through → 10 MB cap.
update storage.buckets set file_size_limit = 1048576, allowed_mime_types = array['image/png','image/jpeg','image/webp']
 where id = 'avatars';
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/png','image/jpeg','image/webp','application/pdf']
 where id = 'verification';

-- ---------- 5. Welcome email bookkeeping ----------------------------------------------
-- Created once; accounts that already exist are marked as welcomed so only new members get it.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'welcome_sent_at') then
    alter table public.profiles add column welcome_sent_at timestamptz;
    update public.profiles set welcome_sent_at = created_at;
  end if;
end $$;

-- Members can't change their own roles, status or welcome-email flag (only admins / server).
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if not public.is_admin() and auth.uid() is not null then
    new.roles := old.roles; new.status := old.status; new.welcome_sent_at := old.welcome_sent_at;
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';
