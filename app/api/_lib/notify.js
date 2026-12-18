// Turns portal notifications into emails. The database writes a row to `notifications` for
// each event (new message, verification decision, new post in a caregiver's region); these
// functions pick up the ones not yet emailed (`emailed_at` is null) and send them via Resend.
//
//  runInstantEmails  new messages + verification results. Called every 2 minutes by the
//                    database (supabase/email_notifications.sql) through /api/notify-emails.
//  runPostDigest     one summary a day of new care requests, called by /api/daily-emails.
//
// Each row is claimed (emailed_at set) before sending, so overlapping runs never send twice;
// Transient send failures release the claim. Invalid recipients stay processed.
import { createClient } from '@supabase/supabase-js';
import { messageEmail, postsDigestEmail, verificationEmail } from './emails.js';
import { emailConfigured, isTestMailbox, sendEmail } from './resend.js';

const MIN = 60 * 1000;
const MESSAGE_DELAY = 2 * MIN;     // give people who are online a moment to read it in the app
const COOLDOWN = 60 * MIN;         // at most one email per conversation per hour

export function adminDb() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (!url || !process.env.SUPABASE_SECRET_KEY) throw new Error('Supabase URL / SUPABASE_SECRET_KEY not set');
  return createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

const iso = (ms) => new Date(ms).toISOString();
const wants = (settings, key) => (settings || {})[key] !== false;

async function emailOf(db, userId) {
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data?.user?.email) throw error || new Error('no email on account');
  return data.user.email;
}

/** Sets emailed_at on rows still unclaimed; returns the ids this run now owns. */
async function claim(db, ids, { skipped = false, unread = false } = {}) {
  if (!ids.length) return [];
  const update = db.from('notifications').update({ emailed_at: new Date().toISOString(), email_skipped: skipped })
    .in('id', ids).is('emailed_at', null);
  if (unread) update.is('read_at', null);
  const { data, error } = await update.select('id');
  if (error) throw error;
  return (data || []).map((r) => r.id);
}
const unclaim = (db, ids) => db.from('notifications').update({ emailed_at: null }).in('id', ids);

export async function runInstantEmails(db = adminDb(), now = Date.now()) {
  if (!emailConfigured()) return { skipped: 'email not configured' };
  const { data: rows, error } = await db.from('notifications')
    .select('id, user_id, kind, title, body, link, read_at, created_at, profiles!inner(full_name, settings, status)')
    .in('kind', ['message', 'verification']).is('emailed_at', null)
    .gt('created_at', iso(now - 2 * 24 * 60 * MIN)).order('created_at').limit(100);
  if (error) throw error;

  let sent = 0, skipped = 0, failed = 0;
  for (const n of rows || []) {
    const prof = n.profiles || {};
    try {
      let msg = null;
      if (n.kind === 'message') {
        if (now - Date.parse(n.created_at) < MESSAGE_DELAY) continue;          // not yet; next run
        const convId = (n.link || '').split('/').pop();
        let skip = n.read_at || prof.status === 'suspended' || !wants(prof.settings, 'email_messages');
        if (!skip) {
          const { count: replied, error: replyError } = await db.from('messages').select('id', { count: 'exact', head: true })
            .eq('conversation_id', convId).eq('sender_id', n.user_id).gt('created_at', n.created_at);
          if (replyError) throw replyError;
          const { count: recent, error: recentError } = await db.from('notifications').select('id', { count: 'exact', head: true })
            .eq('user_id', n.user_id).eq('kind', 'message').eq('link', n.link).neq('id', n.id).eq('email_skipped', false).gt('emailed_at', iso(now - COOLDOWN));
          if (recentError) throw recentError;
          // A message the recipient sent BEFORE this one doesn't mean they've seen the reply.
          skip = replied > 0 || recent > 0;
        }
        if (!skip) msg = messageEmail(prof.full_name, n.title.replace(/^New message from\s+/i, '') || 'A member', n.link);
      } else if (prof.status !== 'suspended') {
        msg = verificationEmail(prof.full_name, /verified/i.test(n.title) && !/another look/i.test(n.title), n.body, n.link || '/portal');
      }
      const recipient = msg ? await emailOf(db, n.user_id) : null;
      if (recipient && isTestMailbox(recipient)) msg = null;
      const [mine] = await claim(db, [n.id], { skipped: !msg, unread: !!msg && n.kind === 'message' });
      if (!mine) continue;                                                    // another run has it
      if (!msg) { skipped++; continue; }
      try { await sendEmail(recipient, msg, { idempotencyKey: `notif-${n.id}` }); sent++; }
      catch (e) { if (!e.permanent) await unclaim(db, [n.id]); throw e; }
    } catch (e) {
      failed++;
      console.error('notify-emails: failed for', n.id, e?.message || e);
    }
  }
  return { sent, skipped, failed };
}

export async function runPostDigest(db = adminDb(), now = Date.now()) {
  if (!emailConfigured()) return { skipped: 'email not configured' };
  const { data: rows, error } = await db.from('notifications')
    .select('id, user_id, title, body, link, profiles!inner(full_name, settings, status)')
    .eq('kind', 'post').is('emailed_at', null).is('read_at', null)
    .gt('created_at', iso(now - 26 * 60 * MIN)).order('created_at', { ascending: false }).limit(2000);
  if (error) throw error;

  // only posts that are still open
  const postIds = [...new Set((rows || []).map((r) => (r.link || '').split('/').pop()).filter(Boolean))];
  const open = new Set();
  for (let i = 0; i < postIds.length; i += 200) {
    const { data } = await db.from('posts').select('id').in('id', postIds.slice(i, i + 200)).eq('status', 'open').gt('expires_at', iso(now));
    (data || []).forEach((p) => open.add(p.id));
  }

  const byUser = new Map();
  for (const r of rows || []) {
    if (!byUser.has(r.user_id)) byUser.set(r.user_id, []);
    byUser.get(r.user_id).push(r);
  }
  let sent = 0, skipped = 0, failed = 0;
  for (const [uid, list] of byUser) {
    const prof = list[0].profiles || {};
    const items = list.filter((r) => open.has((r.link || '').split('/').pop()))
      .map((r) => ({ title: r.body || 'Care request', where: (r.title.match(/ in (.+)$/) || [])[1] || 'your region', link: r.link }));
    try {
      const eligible = items.length && prof.status !== 'suspended' && wants(prof.settings, 'email_posts');
      const recipient = eligible ? await emailOf(db, uid) : null;
      const skip = !recipient || isTestMailbox(recipient);
      const ids = await claim(db, list.map((r) => r.id), { skipped: skip });
      if (!ids.length) continue;
      if (skip) { skipped++; continue; }
      const day = new Date(now).toISOString().slice(0, 10);
      try { await sendEmail(recipient, postsDigestEmail(prof.full_name, items), { idempotencyKey: `digest-${uid}-${day}` }); sent++; }
      catch (e) { if (!e.permanent) await unclaim(db, ids); throw e; }
    } catch (e) {
      failed++;
      console.error('post-digest: failed for', uid, e?.message || e);
    }
  }
  return { sent, skipped, failed };
}
