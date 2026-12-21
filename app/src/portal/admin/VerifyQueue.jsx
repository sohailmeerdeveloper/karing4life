import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, q, errText } from '../../lib/supabase.js';
import { useAsync } from '../../lib/useAsync.js';
import { toast } from '../../lib/toast.jsx';
import { usePortal } from '../context.jsx';
import { LoadFailure, Avatar, Badge, Btn, Card, Empty, Field, IconBtn, Modal, PageHead, Seg, Skel, timeAgo } from '../ui.jsx';
import { DOC_LABEL, signedUrl } from '../pages/Verification.jsx';
import { ROLE_BADGE } from './Users.jsx';
import { reviewDocuments } from './reviewDocuments.js';

/** One card per member with pending documents. Approve or ask for another document. */
export default function VerifyQueue() {
  const { base, refreshCounts } = usePortal();
  const [tab, setTab] = useState('pending');
  const [reject, setReject] = useState(null);
  const [busy, setBusy] = useState('');
  const { data, loading, error: loadError, reload } = useAsync(async () => {
    const docs = await q(supabase.from('verification_documents').select('*').eq('status', tab).order('created_at', { ascending: tab === 'pending' }).limit(300));
    const ids = [...new Set(docs.map((d) => d.user_id))];
    const [ps, cgs, ags, sws] = ids.length ? await Promise.all([
      q(supabase.from('profiles').select('id,full_name,avatar_url,roles,town').in('id', ids)),
      q(supabase.from('caregiver_profiles').select('user_id,credential,license_number,license_expires').in('user_id', ids)),
      q(supabase.from('agency_profiles').select('user_id,business_name,ein,website').in('user_id', ids)),
      q(supabase.from('social_worker_profiles').select('user_id,credential,license_number,organization').in('user_id', ids)),
    ]) : [[], [], [], []];
    const by = Object.fromEntries(ps.map((p) => [p.id, { p, docs: [] }]));
    cgs.forEach((c) => { if (by[c.user_id]) by[c.user_id].cg = c; });
    ags.forEach((a) => { if (by[a.user_id]) by[a.user_id].ag = a; });
    sws.forEach((s) => { if (by[s.user_id]) by[s.user_id].sw = s; });
    docs.forEach((d) => by[d.user_id]?.docs.push(d));
    return Object.values(by).filter((x) => x.docs.length);
  }, [tab]);
  useEffect(() => { refreshCounts(); }, [data, refreshCounts]);   // keep the sidebar badge in step with what the page shows

  const kindOf = (m) => (m.cg ? 'caregiver' : m.ag ? 'agency' : m.sw ? 'socialworker' : 'family');
  const decide = async (m, decision, note) => {
    setBusy(m.p.id + decision);
    const { error, stale } = await reviewDocuments(m.docs, { uid: m.p.id, p_kind: kindOf(m), p_decision: decision, p_note: note || null });
    setBusy('');
    if (stale) {
      setReject(null);
      toast.error('Documents changed', 'Review the updated submission before deciding.');
      return reload();
    }
    if (error) { toast.error('Couldn’t update', errText(error)); return; }
    fetch('/api/notify-emails', { method: 'POST' }).catch(() => {});   // email the member now
    toast(decision === 'verified' ? `${m.p.full_name} is verified` : 'Sent back to the member', 'They’ve been notified.');
    setReject(null); reload(true); refreshCounts();
  };
  const open = async (d) => { try { window.open(await signedUrl(d.file_path), '_blank', 'noopener'); } catch (e) { toast.error('Couldn’t open file', errText(e)); } };

  if (loadError) return <LoadFailure retry={reload} />;
  return (
    <>
      <PageHead title="Verification queue" sub="Check each document against the member’s profile. Licenses can be checked on the NY Office of the Professions website."
        actions={<Btn variant="ghost" icon="external" href="https://www.op.nysed.gov/verification-search" target="_blank" rel="noreferrer noopener">NY license lookup</Btn>} />
      <div style={{ marginBottom: 16 }}><Seg value={tab} onChange={setTab} tabs={[['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected']]} /></div>
      {loading && !data ? <Skel h={160} n={2} /> : !data.length ? <Card><Empty icon="shieldCheck" title={tab === 'pending' ? 'Queue is clear' : 'Nothing here'} body={tab === 'pending' ? 'New uploads will show up here.' : undefined} /></Card> : (
        <div className="stack">{data.map((m) => (
          <Card key={m.p.id}>
            <div className="flex between flex-wrap" style={{ marginBottom: 14, alignItems: 'flex-start' }}>
              <Link to={base + '/users/' + m.p.id} className="flex" style={{ color: 'inherit' }}>
                <Avatar name={m.ag?.business_name || m.p.full_name} url={m.p.avatar_url} />
                <div><strong>{m.ag?.business_name || m.p.full_name}</strong><div className="small muted">{m.p.roles.filter((r) => r !== 'admin').map((r) => ROLE_BADGE[r]).join(' · ')}{m.cg?.credential ? ' · ' + m.cg.credential : ''}{m.sw ? ' · ' + m.sw.credential : ''}{m.p.town ? ' · ' + m.p.town : ''}</div></div>
              </Link>
              {tab === 'pending' && <div className="flex">
                <Btn size="sm" variant="soft-danger" icon="x" onClick={() => setReject({ m, note: '' })}>Send back</Btn>
                <Btn size="sm" variant="success" icon="check" loading={busy === m.p.id + 'verified'} onClick={() => decide(m, 'verified')}>Approve</Btn>
              </div>}
            </div>
            {(m.cg?.license_number || m.cg?.license_expires || m.ag || m.sw) && (
              <div className="tags" style={{ marginBottom: 12 }}>
                {m.cg?.license_number && <span className="tag-s">License #{m.cg.license_number}</span>}
                {m.cg?.license_expires && <span className="tag-s">Expires {new Date(m.cg.license_expires + 'T12:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</span>}
                {m.sw && <span className="tag-s">{m.sw.credential === 'LCSW' ? 'LCSW: check the license to practice' : 'MSW: check the college degree'}</span>}
                {m.sw?.license_number && <span className="tag-s">License #{m.sw.license_number}</span>}
                {m.sw?.organization && <span className="tag-s">{m.sw.organization}</span>}
                {m.ag?.ein && <span className="tag-s">EIN {m.ag.ein}</span>}
                {m.ag?.website && <a className="tag-s" href={m.ag.website} target="_blank" rel="noreferrer noopener">{m.ag.website}</a>}
              </div>
            )}
            <div className="stack-sm">{m.docs.map((d) => (
              <div key={d.id} className="doc-row">
                <span className="d-m"><strong>{d.doc_type === 'reference' ? `Reference: ${d.ref_name}` : DOC_LABEL[d.doc_type]}</strong><span>{d.doc_type === 'reference' ? `${d.ref_relation || 'Reference'} · ${d.ref_contact}` : 'Uploaded ' + timeAgo(d.created_at)}{d.note ? ' · ' + d.note : ''}</span></span>
                {d.file_path ? <IconBtn icon="eye" size="sm" bordered label="Open document" onClick={() => open(d)} /> : d.doc_type !== 'reference' && <Badge tone="muted">No file</Badge>}
              </div>
            ))}</div>
          </Card>
        ))}</div>
      )}
      <Modal open={!!reject} onClose={() => setReject(null)} title="Send back: ask for another document" icon="alert"
        footer={<><Btn variant="ghost" onClick={() => setReject(null)}>Cancel</Btn><Btn variant="danger" icon="send" loading={busy.endsWith('rejected')} onClick={() => decide(reject.m, 'rejected', reject.note)}>Send to member</Btn></>}>
        {reject && <Field label="What should they fix?" hint="The member sees this in their notifications.">{(id) => <textarea id={id} className="pta" autoFocus value={reject.note} onChange={(e) => setReject({ ...reject, note: e.target.value })} placeholder="e.g. The license photo is cut off. Please upload the full page." />}</Field>}
      </Modal>
    </>
  );
}
