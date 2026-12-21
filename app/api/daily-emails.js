// Daily at 9:00 New York time (Vercel Schedules, see vercel.json → schedules.daily-emails):
//  - caregivers get one summary of new care requests posted in their regions
//  - license renewal reminders (api/_lib/license.js)
//  - catch-up for any message/verification email the 2-minute job missed
import { handleSchedule } from '@vercel/schedules';
import { runLicenseReminders } from './_lib/license.js';
import { adminDb, runInstantEmails, runPostDigest } from './_lib/notify.js';

export async function runDaily() {
  const db = adminDb();
  const out = {};
  for (const [name, job] of [['holds', () => db.rpc('purge_email_holds').throwOnError().then(() => 'ok')], ['digest', () => runPostDigest(db)], ['license', () => runLicenseReminders()], ['instant', () => runInstantEmails(db)]]) {
    try { out[name] = await job(); } catch (e) { out[name] = { error: e?.message || String(e) }; console.error(`daily-emails ${name}:`, e?.message || e); }
  }
  console.log('daily-emails', JSON.stringify(out));
  return out;
}

export const POST = handleSchedule(async () => { await runDaily(); });
