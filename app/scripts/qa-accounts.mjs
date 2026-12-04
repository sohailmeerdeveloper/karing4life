// Single-role QA logins for outside testers (ChatGPT / Grok), so they can test what one user
// sees of another user's posts and messages, and that each role is locked out of the others.
//   node scripts/qa-accounts.mjs            → (re)create the four accounts, print the logins
//   node scripts/qa-accounts.mjs --remove   → delete them and everything they created
// All three share one password, kept in .env.local as K4L_QA_PASSWORD (created on first run).
// Remove them before launch.
import { readFileSync, appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const ENV_FILE = new URL('../.env.local', import.meta.url);
const env = Object.fromEntries(readFileSync(ENV_FILE, 'utf8')
  .split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }));
const sb = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const DOMAIN = '@qa.karing4life.com';
const ahead = (d) => new Date(Date.now() + d * 864e5).toISOString();
const ok = (r, what) => { if (r.error) { console.error('✗', what, r.error.message || r.error); process.exit(1); } return r.data; };

const ACCOUNTS = [
  { email: 'qa-family' + DOMAIN, role: 'family', name: 'QA Family Tester', town: 'Smithtown' },
  { email: 'qa-caregiver' + DOMAIN, role: 'caregiver', name: 'QA Caregiver Tester', town: 'Islip' },
  { email: 'qa-agency' + DOMAIN, role: 'agency', name: 'QA Agency Tester', town: 'Hauppauge', business: 'QA Test Home Care' },
  // starts before onboarding with nothing uploaded, so testers see the required degree/license step
  { email: 'qa-socialworker' + DOMAIN, role: 'socialworker', name: 'QA Socialworker Tester', town: 'Riverhead', credential: 'LCSW', onboarded: false },
];

async function existing() {
  const out = []; let page = 1;
  for (;;) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    out.push(...data.users.filter((u) => u.email.endsWith(DOMAIN)));
    if (data.users.length < 200) break; page++;
  }
  return out;
}

async function remove() {
  const users = await existing();
  for (const u of users) ok(await sb.auth.admin.deleteUser(u.id), 'delete ' + u.email);
  console.log(`Removed ${users.length} QA account(s).`);
}

if (process.argv.includes('--remove')) { await remove(); process.exit(0); }

let password = env.K4L_QA_PASSWORD;
if (!password) {
  password = 'QA-' + randomBytes(12).toString('base64url');
  appendFileSync(ENV_FILE, `\n# Single-role QA tester logins (scripts/qa-accounts.mjs). Remove before launch.\nK4L_QA_PASSWORD=${password}\n`);
}

await remove();
for (const a of ACCOUNTS) {
  const r = await sb.auth.admin.createUser({ email: a.email, password, email_confirm: true, user_metadata: { role: a.role, full_name: a.name, business_name: a.business, credential: a.credential } });
  const id = ok(r, 'create ' + a.email).user.id;
  ok(await sb.from('profiles').update({ town: a.town, region_key: 'suffolk', onboarded: a.onboarded ?? true }).eq('id', id), 'profile ' + a.role);

  if (a.role === 'caregiver') {
    ok(await sb.from('caregiver_profiles').update({
      headline: 'QA TEST caregiver – not a real person', bio: 'Test account used for pre-launch QA. Please ignore.',
      credential: 'HHA (Home Health Aide)', care_types: ['companion', 'personal'], recipients: ['Adult'], durations: ['Long-term', 'Short-term'],
      schedule: { days: [1, 2, 3, 4, 5] }, languages: ['English'], years_exp: 2, rate_min: 25, has_car: true, availability: 'available',
      service_regions: ['suffolk'], verification: 'unverified',
    }).eq('user_id', id), 'caregiver profile');
    // Suffolk unlocked (admin grant, no payment), so Suffolk family requests and jobs show in Find work
    ok(await sb.from('region_subscriptions').insert({ user_id: id, region_key: 'suffolk', plan: 'caregiver', status: 'active', source: 'admin', current_period_end: ahead(60) }), 'caregiver region');
  }
  if (a.role === 'agency') {
    ok(await sb.from('agency_profiles').update({ agency_type: 'Home care agency', contact_name: 'QA tester', about: 'Test agency used for pre-launch QA. Please ignore.', website: 'https://example.com', verification: 'unverified' }).eq('user_id', id), 'agency profile');
    ok(await sb.from('region_subscriptions').insert({ user_id: id, region_key: 'suffolk', plan: 'agency', status: 'active', source: 'admin', current_period_end: ahead(60) }), 'agency region');
  }
  console.log(`✓ ${a.role.padEnd(12)} ${a.email}`);
}
console.log('\nPassword for all of them is K4L_QA_PASSWORD in app/.env.local');
