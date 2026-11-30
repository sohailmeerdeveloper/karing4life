-- =====================================================================================
-- License expiration month/year + renewal reminders (client request, 2026-11-30).
-- Run in Supabase: Dashboard → SQL Editor → New query → paste this whole file → Run.
-- Safe to re-run. The same changes are folded into platform_schema.sql.
--
--  license_expires            first day of the month the caregiver's license expires
--                             (they pick Month + Year in Portal → Verification → Step 2).
--  license_reminder_sent_at   set by the daily job api/license-reminders.js once the
--                             "renew your license" email has gone out (2 months before).
--                             Cleared automatically whenever the expiry date changes, so
--                             a renewed license gets its own reminder next time.
-- =====================================================================================

alter table public.caregiver_profiles add column if not exists license_expires date;
alter table public.caregiver_profiles add column if not exists license_reminder_sent_at timestamptz;
alter table public.caregiver_profiles drop constraint if exists cg_license_expires_month;
alter table public.caregiver_profiles add constraint cg_license_expires_month
  check (license_expires is null or (extract(day from license_expires) = 1 and license_expires between date '2000-01-01' and date '2100-12-01'));
create index if not exists cg_license_expires_idx on public.caregiver_profiles (license_expires) where license_reminder_sent_at is null;

-- A new expiry date means a new reminder. Members can't mark their own reminder as sent
-- (only admins and the server job, which uses the secret key, can).
create or replace function public.guard_license_reminder() returns trigger
language plpgsql set search_path = public as
$$
begin
  if new.license_expires is distinct from old.license_expires then
    new.license_reminder_sent_at := null;
  elsif auth.uid() is not null and not public.is_admin() then
    new.license_reminder_sent_at := old.license_reminder_sent_at;
  end if;
  return new;
end $$;
drop trigger if exists guard_cg_license on public.caregiver_profiles;
create trigger guard_cg_license before update on public.caregiver_profiles for each row execute function public.guard_license_reminder();
