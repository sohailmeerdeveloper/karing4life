// POST /api/notify-emails
// Sends any pending "new message" and "verification result" emails. Called every 2 minutes
// by the database (pg_cron + pg_net, see supabase/email_notifications.sql) and right after an
// admin approves or rejects documents. The request carries no data: it only says "check the
// queue", and every email is claimed in the database first, so extra calls are harmless.
import { runInstantEmails } from './_lib/notify.js';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function POST() {
  try {
    return json(200, await runInstantEmails());
  } catch (e) {
    console.error('notify-emails:', e?.message || e);
    return json(500, { error: 'failed' });
  }
}
