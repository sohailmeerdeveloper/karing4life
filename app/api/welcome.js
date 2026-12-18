// POST /api/welcome  (Authorization: Bearer <the member's Supabase access token>)
// Sends the one-time welcome email once the member's address is confirmed (email sign-up
// after clicking the link, or Google sign-in). The browser calls this after sign-in when
// profiles.welcome_sent_at is empty; the database flag makes sure it only goes out once.
//
// Vercel env (Production): VITE_SUPABASE_URL, SUPABASE_SECRET_KEY, RESEND_API_KEY, EMAIL_FROM.
import { createClient } from '@supabase/supabase-js';
import { welcomeEmail } from './_lib/emails.js';
import { emailConfigured, isTestMailbox, sendEmail } from './_lib/resend.js';

const ROLE_ORDER = ['family', 'socialworker', 'caregiver', 'agency'];
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function POST(request) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (!url || !process.env.SUPABASE_SECRET_KEY) return json(503, { error: 'not configured' });
  if (!emailConfigured()) return json(202, { skipped: 'email not configured yet' });   // flag stays empty: sent later

  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.length > 4096) return json(401, { error: 'sign in first' });
  const db = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: { user } = {}, error: ue } = await db.auth.getUser(token);   // verifies the token with Supabase Auth
  if (ue || !user) return json(401, { error: 'sign in first' });
  if (!user.email || !user.email_confirmed_at) return json(409, { error: 'email not confirmed yet' });

  if (isTestMailbox(user.email)) return json(200, { skipped: 'test account' });

  // Claim the flag first so two tabs can't both send it.
  const { data: claimed, error: ce } = await db.from('profiles').update({ welcome_sent_at: new Date().toISOString() })
    .eq('id', user.id).is('welcome_sent_at', null).eq('status', 'active').select('full_name, roles');
  if (ce) return json(500, { error: 'database error' });
  if (!claimed?.length) return json(200, { already: true });

  const prof = claimed[0];
  const role = ROLE_ORDER.find((r) => (prof.roles || []).includes(r)) || user.user_metadata?.role || 'family';
  try {
    await sendEmail(user.email, welcomeEmail(role, prof.full_name || user.user_metadata?.full_name), { idempotencyKey: `welcome-${user.id}` });
  } catch (e) {
    await db.from('profiles').update({ welcome_sent_at: null }).eq('id', user.id);   // try again next sign-in
    console.error('welcome: send failed for', user.id, e?.message || e);
    return json(502, { error: 'send failed' });
  }
  return json(200, { sent: true });
}
