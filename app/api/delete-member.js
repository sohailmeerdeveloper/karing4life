import { createClient } from '@supabase/supabase-js';
import { deletionEmail } from './_lib/emails.js';
import { emailConfigured, isTestMailbox, sendEmail } from './_lib/resend.js';

const reply = (status, body = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request) {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization'))?.[1];
  if (!token || token.length > 4096) return reply(401);
  const { uid, requestedAt = null } = await request.json().catch(() => null) || {};
  if (typeof uid !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(uid)) return reply(400);
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return reply(503);
  // Both role check and deletion run under the caller's identity, including the audit log.
  const caller = createClient(url, process.env.VITE_SUPABASE_PUBLISHABLE_KEY || key, { accessToken: async () => token });
  const { data: admin, error } = await caller.rpc('is_admin');
  if (error || admin !== true) return reply(403);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: lookup } = await db.auth.admin.getUserById(uid);
  if (lookup || !user) return reply(lookup?.status === 404 ? 404 : 502);
  const notify = user.email_confirmed_at && user.email && !isTestMailbox(user.email);
  if (notify && !emailConfigured()) return reply(503);
  const { data: files, error: blocked } = await caller.rpc('prepare_member_deletion', { target: uid, expected: requestedAt });
  if (blocked || !Array.isArray(files)) return reply(409, { reason: blocked?.message === 'Resolve billing first' ? 'billing' : 'changed' });
  for (const bucket of ['avatars', 'verification']) {
    const paths = files.filter(f => f.bucket === bucket && f.path.startsWith(uid + '/')).map(f => f.path);
    while (paths.length) {
      const { error: failed } = await db.storage.from(bucket).remove(paths.splice(0, 100));
      if (failed) return reply(502, { reason: 'storage' });
    }
  }
  const result = await caller.rpc('admin_delete_user', { uid });
  if (result.error) return reply(409);
  if (!notify) return reply(200, { receipt: 'skipped' });
  try {
    await sendEmail(user.email, deletionEmail(), { idempotencyKey: 'deletion-' + user.id });
    return reply(200, { receipt: 'accepted' });
  } catch {
    console.error('Deletion receipt failed for', user.id);
    return reply(200, { receipt: 'failed' });
  }
}
