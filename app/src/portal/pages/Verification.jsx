import { useState } from 'react';
import { useAuth } from '../../lib/auth.jsx';
import { supabase, q, errText } from '../../lib/supabase.js';
import { useAsync } from '../../lib/useAsync.js';
import { toast } from '../../lib/toast.jsx';
import { usePortal } from '../context.jsx';
import { LoadFailure, Badge, Btn, Card, Field, FileDrop, Modal, Notice, PageHead, PIcon, Skel, TrashBtn, IconBtn, confirm, timeAgo } from '../ui.jsx';
import { LICENSED } from '../caregiver.jsx';
import { SW_CRED } from '../nav.js';
import { prepareDocument } from '../../lib/media.js';

export const DOC_LABEL = { gov_id: 'Government-issued ID', library_card: 'Library card', license: 'Professional license', reference: 'Reference', business: 'Business document (EIN letter)', degree: 'College degree' };
const DOC_ICON = { gov_id: 'id', library_card: 'id', license: 'fileCheck', reference: 'users', business: 'building', degree: 'fileCheck' };
export const PROFILE_TABLE = { caregiver: 'caregiver_profiles', agency: 'agency_profiles', family: 'family_profiles', socialworker: 'social_worker_profiles' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const STATUS = { approved: ['Approved', 'ok', 'checkCircle'], pending: ['In review', 'warn', 'hourglass'], rejected: ['Needs another look', 'danger', 'alert'] };

export async function signedUrl(path) {
  const { data, error } = await supabase.storage.from('verification').createSignedUrl(path, 120);
  if (error) throw error;
  return data.signedUrl;
}

// Month + Year the license expires. Saved as the 1st of that month; a daily job emails
// a renewal reminder two months before (api/license-reminders.js).
function LicenseExpiry({ me, value, refresh }) {
  const [y0, m0] = value ? value.split('-').map(Number) : [];
  const [month, setMonth] = useState(m0 ? String(m0) : '');
  const [year, setYear] = useState(y0 ? String(y0) : '');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(!value);
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 11 }, (_, i) => thisYear + i);
  if (y0 && !years.includes(y0)) years.unshift(y0);
  const picked = month && year ? `${year}-${String(month).padStart(2, '0')}-01` : '';
  const changed = picked && picked !== value;
  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from('caregiver_profiles').update({ license_expires: picked }).eq('user_id', me);
    setSaving(false);
    if (error) { toast.error('Couldn’t save the expiration date', errText(error)); return; }
    await refresh();
    setEditing(false);
    toast('Expiration date saved', 'We’ll email you a reminder two months before it expires.');
  };
  const remind = value ? new Date(y0, m0 - 1 - 2, 1) : null;
  const expired = value && new Date(y0, m0, 1) <= new Date();
  return (
    <div className="lic-exp" style={{ marginTop: 16 }}>
      <p style={{ fontSize: 14, fontWeight: 650, marginBottom: 8 }}>License expiration</p>
      {value && !editing ? (
        <div className="flex flex-wrap" style={{ gap: 10, alignItems: 'center' }}>
          <Badge tone={expired ? 'danger' : 'ok'} icon={expired ? 'alert' : 'checkCircle'}>{expired ? 'Expired' : 'Expires'} {MONTHS[m0 - 1]} {y0}</Badge>
          <Btn variant="ghost" size="sm" icon="edit" onClick={() => setEditing(true)}>Edit</Btn>
        </div>
      ) : (
      <div className="flex flex-wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
        <Field label="Month">{(id) => <select id={id} className="psel" value={month} onChange={(e) => setMonth(e.target.value)}><option value="">Month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>}</Field>
        <Field label="Year">{(id) => <select id={id} className="psel" value={year} onChange={(e) => setYear(e.target.value)}><option value="">Year</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>}</Field>
        <div className="pfield flex" style={{ gap: 8 }}>
          <Btn variant="success" icon="check" loading={saving} disabled={!picked || (value && !changed)} onClick={save}>Save</Btn>
          {value && <Btn variant="ghost" onClick={() => { setMonth(String(m0)); setYear(String(y0)); setEditing(false); }}>Cancel</Btn>}
        </div>
      </div>
      )}
      <p className="small muted" style={{ marginTop: 6 }}>
        {!value ? 'We’ll email you a reminder two months before your license expires, so you can renew it and upload the new copy here.'
          : expired ? `Your license expired in ${MONTHS[m0 - 1]} ${y0}. Please renew it, upload the new copy and update the date.`
            : `We’ll email you a renewal reminder in ${MONTHS[remind.getMonth()]} ${remind.getFullYear()}. Renewed early? Click Edit to update the date anytime.`}
      </p>
    </div>
  );
}

/** The member's verification documents plus upload / remove. Shared by this page and onboarding. */
export function useVerificationDocs() {
  const { extra, refresh } = useAuth();
  const { me, role } = usePortal();
  const status = extra[role]?.verification || 'unverified';
  const [busy, setBusy] = useState('');
  const { data: docs, loading, error: loadError, reload } = useAsync(() => q(supabase.from('verification_documents').select('*').eq('user_id', me).order('created_at', { ascending: false })), [me]);
  const has = (t) => (docs || []).some((d) => d.doc_type === t && d.status !== 'rejected');

  const markPending = async () => {
    if (status === 'unverified' || status === 'rejected') {
      const { error } = await supabase.from(PROFILE_TABLE[role]).update({ verification: 'pending' }).eq('user_id', me).select('user_id').single();
      if (error) {
        toast.error('Submission saved, but status didn’t update', 'Contact support before uploading again.');
        return false;
      }
    }
    await refresh();
    return true;
  };
  const upload = async (type, file) => {
    setBusy(type);
    let prepared;
    try { prepared = await prepareDocument(file); }   // photos are shrunk + stripped of location data first
    catch (e) { setBusy(''); toast.error('Can’t use that file', e.message); return; }
    const path = `${me}/${type}-${Date.now()}.${prepared.ext}`;
    const up = await supabase.storage.from('verification').upload(path, prepared.blob, { contentType: prepared.type });
    if (up.error) { setBusy(''); toast.error('Upload failed', errText(up.error)); return; }
    const { error } = await supabase.from('verification_documents').insert({ user_id: me, doc_type: type, file_path: path });
    setBusy('');
    if (error) {
      // A lost response may still have committed. Only remove a confirmed orphan.
      const check = await supabase.from('verification_documents').select('id').eq('user_id', me).eq('file_path', path).maybeSingle();
      if (!check.error && !check.data) await supabase.storage.from('verification').remove([path]);
      reload(true);
      toast.error('Document save not confirmed', 'Check your uploads before trying again.');
      return;
    }
    reload(true);
    if (!(await markPending())) return;
    toast('Uploaded', 'Our team will review it, usually within 1–2 business days.');
    return true;
  };
  const remove = async (d) => {
    if (!(await confirm({ title: 'Remove this document?', body: 'You can upload a new one anytime.', confirm: 'Remove' }))) return;
    // Review may have finished while the member had the confirmation open.
    const { error } = await supabase.from('verification_documents').delete()
      .eq('id', d.id).eq('user_id', me).eq('status', 'pending').select('id').single();
    if (error) { reload(true); toast.error('Couldn’t remove', errText(error)); return; }
    if (d.file_path) {
      const result = await supabase.storage.from('verification').remove([d.file_path]);
      if (result.error) {
        reload(true); await refresh();
        toast.error('Removed from review', 'File removal failed. Contact support to finish cleanup.');
        return;
      }
    }
    // removing the last document in review takes the status back out of "In review" (database trigger)
    reload(true); await refresh(); toast('Removed');
  };
  return { docs, loading, loadError, reload, has, busy, setBusy, upload, remove, markPending };
}

/** Social worker credential: MSW or LCSW, license number, organization. */
function SwCredential({ v, set }) {
  return (
    <div className="pf">
      <Field label="Your credential" hint="MSW: you’ll upload your college degree. LCSW: you’ll upload your license to practice.">{(id) => (
        <select id={id} className="psel" value={v.credential || 'MSW'} onChange={(e) => set({ credential: e.target.value })}>
          {Object.entries(SW_CRED).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>)}</Field>
      <div className="pf-row">
        {v.credential === 'LCSW' && <Field label="NY license number" optional>{(id) => <input id={id} className="pin" maxLength={40} value={v.license_number || ''} onChange={(e) => set({ license_number: e.target.value })} />}</Field>}
        <Field label="Organization" optional hint="Hospital, agency or practice you work with.">{(id) => <input id={id} className="pin" maxLength={140} value={v.organization || ''} onChange={(e) => set({ organization: e.target.value })} />}</Field>
      </div>
    </div>
  );
}
export { SwCredential };
export async function saveSwCredential(me, v) {
  const { error } = await supabase.from('social_worker_profiles').update({
    credential: v.credential === 'LCSW' ? 'LCSW' : 'MSW',
    license_number: v.credential === 'LCSW' ? v.license_number?.trim() || null : null,
    organization: v.organization?.trim() || null,
  }).eq('user_id', me);
  if (error) throw error;
}

function SwCredentialCard() {
  const { extra, refresh } = useAuth();
  const { me } = usePortal();
  const [v, setV] = useState(extra.socialworker || {});
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await saveSwCredential(me, v); await refresh(); toast('Saved'); } catch (e) { toast.error('Couldn’t save', errText(e)); }
    setSaving(false);
  };
  const changed = ['credential', 'license_number', 'organization'].some((k) => (v[k] || '') !== (extra.socialworker?.[k] || ''));
  return (
    <Card title="Your credential" icon="badge">
      <SwCredential v={v} set={(p) => setV((x) => ({ ...x, ...p }))} />
      <div style={{ marginTop: 14 }}><Btn variant="success" icon="check" loading={saving} disabled={!changed} onClick={save}>Save</Btn></div>
    </Card>
  );
}

export default function Verification() {
  const { extra, refresh } = useAuth();
  const { me, role } = usePortal();
  const rp = extra[role] || {};
  const status = rp.verification || 'unverified';
  const licensed = role === 'caregiver' && LICENSED.test(rp.credential || '');
  const [ref, setRef] = useState(null);
  const { docs, loading, loadError, reload, has, busy, setBusy, upload, remove, markPending } = useVerificationDocs();
  const refs = (docs || []).filter((d) => d.doc_type === 'reference' && d.status !== 'rejected').length;

  const addRef = async () => {
    if (!ref.name?.trim() || !ref.contact?.trim()) { toast.error('Add a name and a phone or email'); return; }
    setBusy('reference');
    const { error } = await supabase.from('verification_documents').insert({ user_id: me, doc_type: 'reference', ref_name: ref.name.trim(), ref_contact: ref.contact.trim(), ref_relation: ref.relation?.trim() || null });
    setBusy('');
    if (error) { toast.error('Couldn’t add reference', errText(error)); return; }
    setRef(null); reload(true); if (await markPending()) toast('Reference added');
  };
  const view = async (d) => { try { window.open(await signedUrl(d.file_path), '_blank', 'noopener'); } catch (e) { toast.error('Couldn’t open file', errText(e)); } };

  if (loadError) return <LoadFailure retry={reload} />;
  const steps = role === 'agency'
    ? [['business', 'Business document', 'An IRS EIN letter (CP 575 / 147C) or state registration.', has('business')], ['gov_id', 'Contact’s photo ID', 'Driver’s license, passport or state ID of the business contact.', has('gov_id') || has('library_card')]]
    : role === 'socialworker'
      ? [rp.credential === 'LCSW'
        ? ['license', 'Your license to practice (required)', 'A copy of your New York LCSW license. You can post requests and contact caregivers once it’s uploaded.', has('license')]
        : ['degree', 'Your college degree (required)', 'A copy of your Master of Social Work diploma, or an official transcript showing the MSW was awarded. You can post requests and contact caregivers once it’s uploaded.', has('degree')]]
    : role === 'family'
      ? [['gov_id', 'Photo ID', 'Optional, but caregivers reply more to verified families. A library card also works.', has('gov_id') || has('library_card')]]
      : [['gov_id', 'Government ID or library card', 'Driver’s license, passport, state ID, or a library card.', has('gov_id') || has('library_card')],
        licensed ? ['license', 'Copy of your license', `Your ${(rp.credential || '').split(' (')[0]} license or certificate.`, has('license')] : ['reference', '2–3 references', 'People who’ve seen your work: past clients’ families, supervisors.', refs >= 2]];

  return (
    <>
      <PageHead title="Verification" sub="Documents are seen only by the Karing4Life team, never by other members. Verified members get a badge."
        badge={status === 'verified' ? <Badge tone="ok" icon="badge">Verified</Badge> : status === 'pending' ? <Badge tone="warn" icon="hourglass">In review</Badge> : status === 'rejected' ? <Badge tone="danger" icon="alert">Needs another look</Badge> : null} />
      {status === 'verified' && <Notice tone="ok" icon="badge"><strong>You’re verified.</strong> The badge shows on your profile. If your license renews, upload the new copy here.</Notice>}
      {status === 'rejected' && <Notice tone="danger" icon="alert"><strong>We couldn’t verify the documents you sent.</strong> {(docs || []).find((d) => d.status === 'rejected' && d.note)?.note || 'Please upload a clearer copy.'}</Notice>}
      {status === 'pending' && <Notice tone="warn" icon="hourglass"><strong>Thanks! Your documents are in review.</strong> This usually takes 1–2 business days. We’ll notify you.</Notice>}

      <div className="grid-main" style={{ marginTop: 16 }}>
        <div className="stack">
          {role === 'socialworker' && <SwCredentialCard key={rp.credential} />}
          {steps.map(([type, title, sub, done], i) => (
            <Card key={type}>
              <div className="flex" style={{ alignItems: 'flex-start', gap: 14, marginBottom: 14 }}>
                <span className="stat-ic" style={done ? { background: 'var(--success-50)', color: 'var(--success)' } : undefined}><PIcon name={done ? 'checkCircle' : DOC_ICON[type]} /></span>
                <div className="grow"><h2 style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.02em' }}>Step {i + 1}: {title}</h2><p className="small muted">{sub}</p></div>
                {done && <Badge tone="ok" icon="check">Added</Badge>}
              </div>
              {type === 'reference'
                ? <Btn variant="soft" icon="plus" onClick={() => setRef({})}>Add a reference</Btn>
                : <FileDrop accept="image/png,image/jpeg,image/webp,application/pdf" busy={busy === type} onFile={(f) => upload(type, f)} label={done ? 'Upload another' : 'Drop a file here or click to upload'} />}
              {type === 'license' && role === 'caregiver' && <LicenseExpiry key={rp.license_expires || 'none'} me={me} value={rp.license_expires || ''} refresh={refresh} />}
              {type === 'gov_id' && role !== 'agency' && !done && (
                <div style={{ marginTop: 10 }}><label className="pb pb-link pb-sm" style={{ cursor: 'pointer' }}>Upload a library card instead<input type="file" hidden accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload('library_card', f); }} /></label></div>
              )}
            </Card>
          ))}
          {licensed && (
            <Card><div className="flex between flex-wrap"><div><h2 style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.02em' }}>References (optional)</h2><p className="small muted">Extra references help families decide faster.</p></div><Btn variant="ghost" icon="plus" onClick={() => setRef({})}>Add reference</Btn></div></Card>
          )}
        </div>
        <div className="stack">
          <Card title="Your documents" icon="file">
            {loading ? <Skel h={56} n={2} /> : !docs.length ? <p className="muted small">Nothing uploaded yet.</p> : (
              <div className="stack-sm">{docs.map((d) => {
                const [l, t, ic] = STATUS[d.status];
                return (
                  <div key={d.id} className="doc-row">
                    <span className="d-ic"><PIcon name={DOC_ICON[d.doc_type]} /></span>
                    <span className="d-m"><strong>{d.doc_type === 'reference' ? d.ref_name : DOC_LABEL[d.doc_type]}</strong><span>{d.doc_type === 'reference' ? `${d.ref_relation || 'Reference'} · ${d.ref_contact}` : timeAgo(d.created_at)}</span></span>
                    <Badge tone={t} icon={ic}>{l}</Badge>
                    {d.file_path && <IconBtn icon="eye" size="sm" label="View" onClick={() => view(d)} />}
                    {d.status === 'pending' && <TrashBtn size="sm" label="Remove" onClick={() => remove(d)} />}
                  </div>
                );
              })}</div>
            )}
          </Card>
          <Notice icon="lock">Files are stored privately and encrypted. Only our verification team can open them.</Notice>
        </div>
      </div>

      <Modal open={!!ref} onClose={() => setRef(null)} title="Add a reference" icon="users"
        footer={<><Btn variant="ghost" onClick={() => setRef(null)}>Cancel</Btn><Btn variant="success" icon="check" loading={busy === 'reference'} onClick={addRef}>Add reference</Btn></>}>
        {ref && <div className="pf">
          <Field label="Name">{(id) => <input id={id} className="pin" maxLength={120} value={ref.name || ''} onChange={(e) => setRef({ ...ref, name: e.target.value })} autoFocus />}</Field>
          <Field label="Phone or email">{(id) => <input id={id} className="pin" maxLength={160} value={ref.contact || ''} onChange={(e) => setRef({ ...ref, contact: e.target.value })} />}</Field>
          <Field label="How do they know you?" optional>{(id) => <input id={id} className="pin" maxLength={120} placeholder="e.g. Former client’s daughter" value={ref.relation || ''} onChange={(e) => setRef({ ...ref, relation: e.target.value })} />}</Field>
          <p className="small muted">We may contact them to confirm. Please let them know.</p>
        </div>}
      </Modal>
    </>
  );
}
