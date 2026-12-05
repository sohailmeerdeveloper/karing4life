// Checks the backend hardening (supabase/security_and_scale.sql) against the live database.
//   node scripts/backendtest.mjs
// Creates two throwaway accounts (@bktest.karing4life.com), runs every check, then deletes them.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  .split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }));
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, opts);
const client = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, opts);
const DOMAIN = '@bktest.karing4life.com';
const PW = 'BK-' + randomBytes(12).toString('base64url');

let pass = 0, fail = 0;
const check = (cond, what, extra) => { if (cond) { pass++; console.log('  ✓', what); } else { fail++; console.log('  ✗', what, extra ?? ''); } };
const signIn = async (email) => { const c = client(); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw new Error(email + ': ' + error.message); return c; };

async function cleanup() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const u of data.users.filter((x) => x.email?.endsWith(DOMAIN))) await admin.auth.admin.deleteUser(u.id);
}
async function mk(local, role, name) {
  const { data, error } = await admin.auth.admin.createUser({ email: local + DOMAIN, password: PW, email_confirm: true, user_metadata: { role, full_name: name } });
  if (error) throw error;
  return data.user.id;
}

await cleanup();
try {
  const { data: region } = await admin.from('regions').select('key').limit(1).single();
  const fam = await mk('family', 'family', 'Test Family'), cg = await mk('caregiver', 'caregiver', 'Test Caregiver'), other = await mk('other', 'caregiver', 'Other Caregiver');
  await admin.from('profiles').update({ region_key: region.key, town: 'Testville', onboarded: true }).in('id', [fam, cg, other]);
  await admin.from('caregiver_profiles').update({ service_regions: [region.key] }).in('user_id', [cg, other]);

  console.log('Welcome flag');
  const { data: p0 } = await admin.from('profiles').select('welcome_sent_at').eq('id', fam).single();
  check(p0 && p0.welcome_sent_at === null, 'new accounts start without a welcome email sent', p0);
  const f = await signIn('family' + DOMAIN);
  await f.from('profiles').update({ welcome_sent_at: new Date().toISOString() }).eq('id', fam);
  const { data: p1 } = await admin.from('profiles').select('welcome_sent_at').eq('id', fam).single();
  check(p1.welcome_sent_at === null, 'members cannot set their own welcome flag', p1);

  console.log('Encrypted messaging');
  const { data: postId, error: pe } = await f.rpc('create_post', { p: { as: 'family', title: 'Backend test request', body: 'Testing encrypted messages end to end, please ignore.', region_key: region.key, town: 'Testville', care_types: ['companion'], recipient: 'Adult', duration: 'Long-term', schedule: { days: [1] } } });
  check(!pe, 'family can post a request', pe?.message);
  const SECRET = 'My number is 555-0199, call after 5';
  const { data: conv, error: se } = await f.rpc('start_conversation', { p_as: 'family', p_other: cg, p_post: postId, p_body: SECRET });
  check(!se && conv, 'family starts a conversation', se?.message);
  const c = await signIn('caregiver' + DOMAIN);
  const { error: ie } = await c.from('messages').insert({ conversation_id: conv, sender_id: cg, body: 'Hi! Happy to help.' });
  check(!ie, 'caregiver replies with a normal insert', ie?.message);

  const { data: raw } = await admin.from('messages').select('body, body_enc').eq('conversation_id', conv);
  check(raw?.length === 2 && raw.every((m) => m.body === '' && m.body_enc && !String(m.body_enc).includes('555')), 'database stores ciphertext only (no plain text in the table)', raw);
  const { data: rawc } = await admin.from('conversations').select('last_message, last_message_enc').eq('id', conv).single();
  check(rawc.last_message === '' && rawc.last_message_enc, 'inbox preview is encrypted too', rawc);
  const { data: notes } = await admin.from('notifications').select('body').eq('kind', 'message').in('user_id', [fam, cg]);
  check(notes?.length && notes.every((n) => !n.body.includes('555')), 'notifications never contain message text', notes);

  const { data: thread, error: te } = await c.rpc('conversation_messages', { p_conv: conv });
  check(!te && thread?.[0]?.body === SECRET && thread[1]?.body === 'Hi! Happy to help.', 'members read the conversation decrypted', te?.message || thread);
  const { data: inbox } = await f.rpc('my_conversations', { p_role: 'family' });
  check(inbox?.[0]?.last_message === 'Hi! Happy to help.' && !('last_message_enc' in inbox[0]), 'inbox shows the decrypted preview', inbox?.[0]);
  const o = await signIn('other' + DOMAIN);
  const { error: oe } = await o.rpc('conversation_messages', { p_conv: conv });
  check(oe, 'another member cannot read the conversation', 'it returned rows');
  const { data: od } = await o.from('messages').select('*').eq('conversation_id', conv);
  check(!od?.length, 'another member cannot select the rows directly');
  const { error: ke } = await o.rpc('msg_key');
  check(ke, 'the encryption key is not reachable through the API');
  const { error: ue } = await admin.from('messages').insert({ conversation_id: conv, sender_id: cg, body: '' });
  check(ue, 'empty messages are rejected');

  console.log('Storage');
  const { data: av } = await admin.storage.getBucket('avatars');
  check(av?.file_size_limit === 1048576, 'avatars bucket capped at 1 MB (photos are compressed first)', av?.file_size_limit);
  const { data: vb } = await admin.storage.getBucket('verification');
  check(vb && !vb.public && vb.file_size_limit === 10485760, 'verification bucket private, 10 MB cap', vb);
} catch (e) {
  fail++; console.log('  ✗ crashed:', e.message);
} finally {
  await cleanup();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
