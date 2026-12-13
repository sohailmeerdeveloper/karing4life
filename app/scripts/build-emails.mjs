// Builds the Supabase auth email templates and a preview page from api/_lib/emails.js.
//   node scripts/build-emails.mjs
// Output: supabase/email-templates/*.html (paste each into Supabase → Authentication → Emails)
//         supabase/email-templates/SUBJECTS.md (the subject line for each)
//         supabase/email-templates/_preview.html (every email with sample data, for review)
import { mkdirSync, writeFileSync } from 'node:fs';
import { AUTH_TEMPLATES, welcomeEmail, licenseReminderEmail, messageEmail, verificationEmail, postsDigestEmail } from '../api/_lib/emails.js';

const out = new URL('../supabase/email-templates/', import.meta.url);
mkdirSync(out, { recursive: true });

const rows = [];
for (const t of AUTH_TEMPLATES) {
  // ASCII only (curly quotes etc. become &#...; codes) so copy/paste can't garble them
  writeFileSync(new URL(t.file, out), t.html().replace(/[^\x00-\x7F]/gu, (c) => `&#${c.codePointAt(0)};`));
  rows.push(`| ${t.dashboard} | ${t.subject} | \`${t.file}\` |`);
}
writeFileSync(new URL('SUBJECTS.md', out), `# Supabase auth email templates

Supabase → Authentication → Emails. For each template: paste the subject, then replace the
whole message body with the contents of the file (switch the editor to "Source" / HTML).
Regenerate after wording changes: \`node scripts/build-emails.mjs\`.

| Template in Supabase | Subject | File |
|---|---|---|
${rows.join('\n')}

The welcome, new message, verification, daily new-requests and license emails are sent by our
own code through Resend (api/welcome.js, api/notify-emails.js, api/daily-emails.js) and don't
need pasting anywhere.
`);

// preview with sample data in place of the {{ }} placeholders
const sample = (h) => h
  .replace(/\{\{ if \.Data\.full_name \}\} \{\{ \.Data\.full_name \}\}\{\{ end \}\}/g, ' Maria Lopez')
  .replace(/\{\{ \.ConfirmationURL \}\}/g, 'https://karing4life.com/portal#sample')
  .replace(/\{\{ \.Token \}\}/g, '482913').replace(/\{\{ \.Email \}\}/g, 'maria@example.com')
  .replace(/\{\{ \.NewEmail \}\}/g, 'maria.lopez@example.com').replace(/\{\{ \.OldEmail \}\}/g, 'old.maria@example.com')
  .replace(/\{\{ \.Provider \}\}/g, 'Google');
const all = [
  ...AUTH_TEMPLATES.map((t) => [t.dashboard, t.subject, sample(t.html())]),
  ...['family', 'socialworker', 'caregiver', 'agency'].map((r) => { const m = welcomeEmail(r, 'Maria Lopez'); return [`Welcome (${r})`, m.subject, m.html]; }),
  (() => { const m = messageEmail('Maria Lopez', 'Aisha Rahman', '/portal/family/messages/sample'); return ['New message', m.subject, m.html]; })(),
  (() => { const m = verificationEmail('Maria Lopez', true, '', '/portal/caregiver/verification'); return ['Verification approved', m.subject, m.html]; })(),
  (() => { const m = verificationEmail('Maria Lopez', false, 'The photo of your license is blurry. Please upload a sharper copy where the license number is readable.', '/portal/caregiver/verification'); return ['Verification needs another look', m.subject, m.html]; })(),
  (() => { const m = postsDigestEmail('Maria Lopez', [
    { title: 'Weekday companion for my father', where: 'Queens', link: '/portal/caregiver/posts/1' },
    { title: 'Postpartum doula and newborn help', where: 'Brooklyn', link: '/portal/caregiver/posts/2' },
    { title: 'Saturday respite for Mom’s caregiver', where: 'Queens', link: '/portal/caregiver/posts/3' }]); return ['Daily new requests (caregivers)', m.subject, m.html]; })(),
  (() => { const m = licenseReminderEmail('Maria Lopez', 'February 2027', false); return ['License reminder', m.subject, m.html]; })(),
];
const frames = all.map(([name, subject, html], i) => `<section id="e${i}"><h2>${name}</h2><p class="s">Subject: <b>${subject.replace(/</g, '&lt;')}</b></p><iframe title="${name}" srcdoc="${html.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe></section>`).join('\n');
writeFileSync(new URL('_preview.html', out), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Karing4Life emails</title>
<style>body{font-family:system-ui,sans-serif;background:#eee;margin:0;padding:24px}nav{margin-bottom:20px;display:flex;flex-wrap:wrap;gap:8px}nav a{background:#fff;padding:6px 12px;border-radius:99px;color:#283618;text-decoration:none;font-size:14px}
section{display:inline-block;vertical-align:top;margin:0 20px 30px 0}h2{font-size:16px;margin:0 0 4px}.s{margin:0 0 8px;font-size:13px;color:#555}iframe{width:640px;height:900px;border:0;border-radius:12px;background:#fff;display:block}</style></head>
<body><nav>${all.map(([n], i) => `<a href="#e${i}">${n}</a>`).join('')}</nav>${frames}
<script>/* size each frame to its email so there's no empty space below */
document.querySelectorAll('iframe').forEach((f) => { const fit = () => { try { f.style.height = f.contentDocument.documentElement.scrollHeight + 'px'; } catch (e) {} }; f.addEventListener('load', () => { fit(); setTimeout(fit, 600); }); });</script></body></html>`);
console.log(`wrote ${AUTH_TEMPLATES.length} templates + preview to supabase/email-templates/`);
