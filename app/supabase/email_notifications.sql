-- Karing4Life: email notifications (new message, verification result, daily new-requests summary).
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once. Run AFTER the other files.
--
-- What it does:
--  1. notifications.emailed_at: when the email for that notification was sent (or skipped).
--     Everything already in the table is marked as handled, so nobody gets old emails.
--  2. Every 2 minutes, if a message/verification email is waiting, the database calls
--     https://www.karing4life.com/api/notify-emails, which sends it through Resend.
--     (The daily summary of new care requests runs from Vercel at 9:00, see vercel.json.)

-- 1. ---------- column ----------
alter table public.notifications add column if not exists emailed_at timestamptz;
update public.notifications set emailed_at = coalesce(read_at, created_at) where emailed_at is null;
create index if not exists notif_email_queue_idx on public.notifications (created_at) where emailed_at is null;
create index if not exists notif_emailed_idx on public.notifications (user_id, link, emailed_at) where kind = 'message';

-- 2. ---------- 2-minute timer ----------
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'k4l-notify-emails';
end $$;

select cron.schedule('k4l-notify-emails', '*/2 * * * *', $job$
  select net.http_post(
           url     := 'https://www.karing4life.com/api/notify-emails',
           body    := '{}'::jsonb,
           headers := '{"Content-Type":"application/json"}'::jsonb)
   where exists (select 1 from public.notifications
                  where emailed_at is null and kind in ('message','verification')
                    and created_at > now() - interval '2 days')
$job$);

-- Check: should list one row named k4l-notify-emails
select jobname, schedule, active from cron.job where jobname = 'k4l-notify-emails';
