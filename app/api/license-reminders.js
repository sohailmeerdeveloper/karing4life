// Daily job (Vercel Schedules, see vercel.json → schedules.license-reminders).
// Emails every caregiver whose license expires within the next two months, once per
// expiry date, and drops a matching notification in their portal.
//
// Needs these Vercel environment variables (Production):
//   VITE_SUPABASE_URL      already set for the site
//   SUPABASE_SECRET_KEY    Supabase secret key (server only, never VITE_-prefixed)
//   RESEND_API_KEY         email sending (Resend)
//   EMAIL_FROM             e.g. "Karing4Life <hello@mail.karing4life.com>" on a domain verified in Resend
//                          (REMINDER_FROM still works as the old name)
import { handleSchedule } from '@vercel/schedules';
import { createClient } from '@supabase/supabase-js';
import { licenseReminderEmail } from './_lib/emails.js';
import { emailConfigured, sendEmail } from './_lib/resend.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Today's date in New York as YYYY-MM-DD, plus the same day two months later.
function window2m(now = new Date()) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now).split('-').map(Number);
  const c = new Date(Date.UTC(y, m - 1 + 2, d));
  return { today: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, cutoff: c.toISOString().slice(0, 10) };
}

function message(name, expires, today) {
  const [y, m] = expires.split('-').map(Number);
  const when = `${MONTHS[m - 1]} ${y}`;
  const past = expires <= today;
  return { ...licenseReminderEmail(name, when, past), when, past };
}

export async function runLicenseReminders() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (!url || !process.env.SUPABASE_SECRET_KEY) throw new Error('Supabase URL / SUPABASE_SECRET_KEY not set');
  if (!emailConfigured()) {
    // Don't mark anything as sent until email works, so nobody misses their reminder.
    console.error('license-reminders: RESEND_API_KEY / EMAIL_FROM not set, skipping');
    return { sent: 0, failed: 0, skipped: 'email not configured' };
  }
  const db = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const { today, cutoff } = window2m();

  const { data: due, error } = await db.from('caregiver_profiles')
    .select('user_id, license_expires, profiles!inner(full_name, status)')
    .not('license_expires', 'is', null).is('license_reminder_sent_at', null)
    .lte('license_expires', cutoff).limit(500);
  if (error) throw error;

  let sent = 0, failed = 0;
  for (const row of due || []) {
    if (row.profiles?.status === 'suspended') continue;
    try {
      const { data: u, error: ue } = await db.auth.admin.getUserById(row.user_id);
      if (ue || !u?.user?.email) throw ue || new Error('no email on account');
      const msg = message(row.profiles?.full_name, row.license_expires, today);
      // Claim the row first so an overlapping run can't email the same person twice.
      const { data: claimed } = await db.from('caregiver_profiles').update({ license_reminder_sent_at: new Date().toISOString() })
        .eq('user_id', row.user_id).eq('license_expires', row.license_expires).is('license_reminder_sent_at', null).select('user_id');
      if (!claimed?.length) continue;
      try { await sendEmail(u.user.email, msg, { idempotencyKey: `license-${row.user_id}-${row.license_expires}` }); }
      catch (e) { await db.from('caregiver_profiles').update({ license_reminder_sent_at: null }).eq('user_id', row.user_id); throw e; }
      await db.from('notifications').insert({
        user_id: row.user_id, kind: 'license', link: '/portal/caregiver/verification',
        title: msg.past ? 'Your license has expired' : `Your license expires in ${msg.when}`,
        body: 'Renew it, then upload the new copy and update the expiration date.',
      });
      sent++;
    } catch (e) {
      failed++;
      console.error('license-reminders: failed for', row.user_id, e?.message || e);
    }
  }
  console.log(`license-reminders: ${sent} sent, ${failed} failed, ${(due || []).length} due (cutoff ${cutoff})`);
  return { sent, failed };
}

export const POST = handleSchedule(async () => { await runLicenseReminders(); });
