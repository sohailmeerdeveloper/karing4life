-- Keep existing request allowances aligned without rewriting purchased or used contacts.
begin;
create or replace function k4l_private.sync_free_contacts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.contact_quotas set free_limit = (new.value #>> '{}')::integer
    where free_limit is distinct from (new.value #>> '{}')::integer;
  return new;
end $$;
revoke all on function k4l_private.sync_free_contacts() from public, anon, authenticated;
create or replace trigger sync_free_contacts after update of value on public.app_settings
  for each row when (new.key = 'free_contacts_per_post' and old.value is distinct from new.value)
  execute function k4l_private.sync_free_contacts();
update public.contact_quotas set free_limit = public.setting_int('free_contacts_per_post')
  where free_limit <> public.setting_int('free_contacts_per_post')
  and exists (select 1 from public.app_settings where key = 'free_contacts_per_post');

-- A discussion may have been hidden since the commenter opened it.
create or replace function k4l_private.require_visible_discussion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.kk_posts k join public.profiles p on p.id=k.author_id
    where k.id=new.post_id and k.status <> 'hidden' and p.status='active' for share of k) then
    raise exception 'This discussion is no longer available.';
  end if;
  return new;
end $$;
revoke all on function k4l_private.require_visible_discussion() from public, anon, authenticated;
create or replace trigger require_visible_discussion before insert on public.kk_comments
  for each row execute function k4l_private.require_visible_discussion();
commit;
