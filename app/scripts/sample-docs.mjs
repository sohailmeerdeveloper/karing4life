// Gives the seeded verification-queue items (no file) a small "SAMPLE" PDF so the admin demo can open them.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]));
const sb = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const LABEL = { gov_id: 'Government ID', business: 'Business document (EIN letter)', license: 'License' };
function pdf(lines) {
  const text = lines.map((l, i) => `BT /F1 ${i ? 14 : 28} Tf 60 ${720 - i * 34} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`];
  let out = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
}
const { data: docs } = await sb.from('verification_documents').select('id,user_id,doc_type').is('file_path', null).neq('doc_type', 'reference');
const ids = [...new Set(docs.map((d) => d.user_id))];
const { data: ps } = await sb.from('profiles').select('id,full_name').in('id', ids);
const { data: users } = await sb.auth.admin.listUsers({ perPage: 200 });
const seeded = new Set(users.users.filter((u) => /@(demo|seed|example)\.|karing4life\.com$/.test(u.email) && !/@qa\./.test(u.email)).map((u) => u.id));
for (const d of docs) {
  const name = ps.find((p) => p.id === d.user_id)?.full_name || 'Member';
  const email = users.users.find((u) => u.id === d.user_id)?.email || '';
  if (!seeded.has(d.user_id)) { console.log('skip (not seed data)', email); continue; }
  const path = `${d.user_id}/sample-${d.doc_type}-${d.id.slice(0, 8)}.pdf`;
  const body = pdf(['SAMPLE DOCUMENT', LABEL[d.doc_type] || d.doc_type, name, 'Demo data for the verification queue.', 'Not a real document.']);
  const up = await sb.storage.from('verification').upload(path, new Blob([body], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: true });
  if (up.error) { console.log('upload failed', up.error.message); continue; }
  const { error } = await sb.from('verification_documents').update({ file_path: path }).eq('id', d.id);
  console.log(email, d.doc_type, error?.message || 'ok');
}
