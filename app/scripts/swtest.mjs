// End-to-end check of the social worker (MSW / LCSW) rules against the live database.
//   node scripts/swtest.mjs
// Creates throwaway accounts (@swtest.karing4life.com), runs every rule, then deletes them.
// Uses the QA caregiver (scripts/qa-accounts.mjs) and the demo login (scripts/seed.mjs).
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  .split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }));
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, opts);
const client = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, opts);
const DOMAIN = '@swtest.karing4life.com';
const PW = 'SW-' + randomBytes(12).toString('base64url');

let pass = 0, fail = 0;
const check = (cond, what, extra) => { if (cond) { pass++; console.log('  ✓', what); } else { fail++; console.log('  ✗', what, extra ?? ''); } };
const signIn = async (email, password) => { const c = client(); const { error } = await c.auth.signInWithPassword({ email, password }); if (error) throw new Error(email + ': ' + error.message); return c; };

async function cleanup() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const u of data.users.filter((x) => x.email.endsWith(DOMAIN))) {
    const { data: files } = await admin.storage.from('verification').list(u.id);
    if (files?.length) await admin.storage.from('verification').remove(files.map((f) => u.id + '/' + f.name));
    await admin.auth.admin.deleteUser(u.id);
  }
}

await cleanup();
try {
  console.log('Sign-up');
  const { data: cu, error: ce } = await admin.auth.admin.createUser({ email: 'lcsw' + DOMAIN, password: PW, email_confirm: true,
    user_metadata: { role: 'socialworker', full_name: 'Test Social Worker', credential: 'lcsw', organization: 'Test Family Services' } });
  if (ce) throw ce;
  const swId = cu.user.id;
  const { data: prof } = await admin.from('profiles').select('roles').eq('id', swId).single();
  check(prof.roles.join() === 'socialworker', 'new account gets the socialworker role', prof.roles);
  const { data: swp } = await admin.from('social_worker_profiles').select('*').eq('user_id', swId).single();
  check(swp?.credential === 'LCSW' && swp.organization === 'Test Family Services' && swp.verification === 'unverified', 'social_worker_profiles row: LCSW, organization, unverified', swp);
  await admin.from('profiles').update({ region_key: 'suffolk', town: 'Riverhead', onboarded: true }).eq('id', swId);

  const sw = await signIn('lcsw' + DOMAIN, PW);
  const POST = { as: 'socialworker', title: 'Weekday companion for an older client', body: 'Afternoons, light mobility help, friendly and patient.', region_key: 'suffolk', town: 'Riverhead', care_types: ['companion'], recipient: 'Adult', duration: 'Long-term', schedule: { days: [1, 3, 5] } };

  console.log('Upload rule');
  let r = await sw.rpc('create_post', { p: POST });
  check(r.error && /degree or license/.test(r.error.message), 'cannot post before uploading a credential', r.error?.message);
  await sw.from('social_worker_profiles').update({ verification: 'pending' }).eq('user_id', swId);
  r = await sw.rpc('create_post', { p: POST });
  check(r.error && /degree or license/.test(r.error.message), 'marking itself "pending" without a document is not enough', r.error?.message);
  r = await sw.from('social_worker_profiles').update({ verification: 'verified' }).eq('user_id', swId).select('verification').single();
  check(r.data?.verification !== 'verified', 'cannot self-verify', r.data);
  const path = `${swId}/license-${Date.now()}.pdf`;
  r = await sw.storage.from('verification').upload(path, new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), { contentType: 'application/pdf' });
  check(!r.error, 'uploads the license file to private storage', r.error?.message);
  r = await sw.from('verification_documents').insert({ user_id: swId, doc_type: 'license', file_path: path });
  check(!r.error, 'saves the license document (doc_type license)', r.error?.message);
  r = await sw.from('verification_documents').insert({ user_id: swId, doc_type: 'degree', file_path: path });
  check(!r.error, 'degree documents are accepted too (MSW)', r.error?.message);

  console.log('Posting (same as a family)');
  r = await sw.rpc('create_post', { p: POST });
  check(!r.error && r.data, 'can post once the credential is uploaded', r.error?.message);
  const postId = r.data;
  const { data: post } = await admin.from('posts').select('kind,expires_at').eq('id', postId).single();
  check(post?.kind === 'socialworker', 'post kind is socialworker', post);
  check(Math.round((new Date(post.expires_at) - Date.now()) / 864e5) === 14, 'request stays open 14 days');
  const { data: quota } = await sw.from('contact_quotas').select('*').eq('post_id', postId).single();
  check(quota?.free_limit === 10 && quota.used === 0, '10 free contacts on the request', quota);
  const { data: log } = await sw.from('family_post_log').select('kind').eq('user_id', swId);
  check(log?.length === 1 && log[0].kind === 'socialworker', 'cooldown logged for the socialworker role', log);
  r = await sw.rpc('create_post', { p: { ...POST, title: 'A second request right away' } });
  check(r.error && /once every 14 days/.test(r.error.message), 'second request within 14 days is refused', r.error?.message);
  await sw.from('posts').delete().eq('id', postId);
  r = await sw.rpc('create_post', { p: POST });
  check(r.error && /once every 14 days/.test(r.error.message), 'deleting the request does not reset the cooldown', r.error?.message);
  // put it back for the next tests (admin bypass of the cooldown)
  await admin.from('family_post_log').delete().eq('user_id', swId);
  r = await sw.rpc('create_post', { p: POST });
  const post2 = r.data;
  r = await sw.rpc('create_post', { p: { ...POST, as: 'family' } });
  check(r.error, 'cannot post as a family without the family role');
  r = await sw.rpc('create_post', { p: { ...POST, as: 'agency' } });
  check(r.error, 'cannot post as an agency');

  console.log('Search and visibility');
  r = await sw.rpc('search_caregivers', { f: { regions: ['suffolk'] } });
  check(!r.error && Array.isArray(r.data), `can search caregivers (${r.data?.length ?? 0} in Suffolk)`, r.error?.message);
  const anon = client();
  r = await anon.rpc('public_request_teasers');
  check(r.data?.some((x) => x.id === post2), 'request appears on the public /requests teaser');

  const cg = await signIn('qa-caregiver@qa.karing4life.com', env.K4L_QA_PASSWORD);
  const { data: { user: cgUser } } = await cg.auth.getUser();
  r = await cg.from('posts').select('id,kind').eq('id', post2).maybeSingle();
  check(r.data?.kind === 'socialworker', 'caregiver with Suffolk access sees the request');
  r = await cg.rpc('member_cards', { ids: [swId] });
  check(r.data?.[0]?.full_name === 'Test Social Worker' && !r.data[0].town, 'caregiver sees the social worker by full name, no town', r.data);
  const { data: notif } = await admin.from('notifications').select('title').eq('user_id', cgUser.id).eq('link', '/portal/caregiver/posts/' + post2);
  check(notif?.[0]?.title?.startsWith('New care request'), 'caregiver is notified of a new care request', notif);

  console.log('Messaging');
  r = await cg.rpc('start_conversation', { p_as: 'caregiver', p_other: swId, p_post: post2, p_body: 'Hello, I can help with this.' });
  check(!r.error, 'caregiver can reply to the request', r.error?.message);
  const conv1 = r.data;
  const { data: c1 } = await admin.from('conversations').select('role_b,counted').eq('id', conv1).single();
  check(c1?.role_b === 'socialworker' && !c1.counted, 'conversation lands in the social worker portal, free', c1);
  const { data: n1 } = await admin.from('notifications').select('link').eq('user_id', swId).eq('kind', 'message');
  check(n1?.[0]?.link === '/portal/socialworker/messages/' + conv1, 'social worker gets a message notification for their portal', n1);
  r = await sw.from('messages').insert({ conversation_id: conv1, sender_id: swId, body: 'Thanks! When are you free?' });
  check(!r.error, 'social worker can answer in the conversation', r.error?.message);

  const demo = await signIn('demo@karing4life.com', env.K4L_DEMO_PASSWORD || 'Karing4Life-Demo-2026');
  const { data: { user: demoUser } } = await demo.auth.getUser();
  r = await sw.rpc('start_conversation', { p_as: 'socialworker', p_other: demoUser.id, p_post: post2, p_body: 'Hi, are you available for this request?' });
  check(!r.error, 'social worker can contact a caregiver from the request', r.error?.message);
  const { data: q2 } = await sw.from('contact_quotas').select('used').eq('post_id', post2).single();
  check(q2?.used === 1, 'that used 1 of the 10 contacts', q2);
  await admin.from('contact_quotas').update({ used: 10 }).eq('post_id', post2);
  const { data: other } = await admin.from('profiles').select('id').contains('roles', ['caregiver']).neq('id', demoUser.id).neq('id', cgUser.id).limit(1);
  if (other?.length) {
    r = await sw.rpc('start_conversation', { p_as: 'socialworker', p_other: other[0].id, p_post: post2, p_body: 'Hello' });
    check(r.error && /QUOTA/.test(r.error.message), 'after 10 contacts the contact-pack message appears', r.error?.message);
  }
  r = await sw.rpc('start_conversation', { p_as: 'socialworker', p_other: (await admin.from('profiles').select('id').eq('roles', '{agency}').limit(1)).data?.[0]?.id, p_post: post2, p_body: 'Hello' });
  check(r.error, 'cannot message an agency');

  console.log('Admin');
  r = await demo.rpc('admin_users', { f: { role: 'socialworker' } });
  check(r.data?.some((u) => u.id === swId && u.business_name === 'Test Family Services'), 'admin can filter users by Social worker (organization shown)', r.error?.message);
  r = await demo.rpc('admin_stats');
  check(r.data?.socialworkers >= 1, `admin stats count social workers (${r.data?.socialworkers})`);
  r = await demo.rpc('admin_verify', { uid: swId, p_kind: 'socialworker', p_decision: 'verified', p_note: null });
  check(!r.error, 'admin approves the license', r.error?.message);
  const { data: v } = await admin.from('social_worker_profiles').select('verification').eq('user_id', swId).single();
  check(v?.verification === 'verified', 'social worker is now verified');
  const { data: n2 } = await admin.from('notifications').select('link').eq('user_id', swId).eq('kind', 'verification');
  check(n2?.[0]?.link === '/portal/socialworker/verification', 'verified notification links to their portal', n2);

  console.log('Families still work');
  const { data: fu } = await admin.auth.admin.createUser({ email: 'family' + DOMAIN, password: PW, email_confirm: true, user_metadata: { role: 'family', full_name: 'Test Family' } });
  const fam = await signIn('family' + DOMAIN, PW);
  r = await fam.rpc('create_post', { p: { ...POST, as: 'family' } });
  check(!r.error, 'a family can still post without uploading anything', r.error?.message);
  const { data: flog } = await fam.from('family_post_log').select('kind').eq('user_id', fu.user.id);
  check(flog?.[0]?.kind === 'family', 'family cooldown logged as family');
  r = await fam.rpc('create_post', { p: { ...POST, as: 'family' } });
  check(r.error && /once every 14 days/.test(r.error.message), 'family cooldown still enforced');
} finally {
  await cleanup();
  console.log(`\n${pass} passed, ${fail} failed. Test accounts removed.`);
  process.exit(fail ? 1 : 0);
}
