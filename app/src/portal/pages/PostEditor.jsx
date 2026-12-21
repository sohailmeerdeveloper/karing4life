import { useSettings } from '../../lib/settings.jsx';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { supabase, q, errText } from '../../lib/supabase.js';
import { useAsync } from '../../lib/useAsync.js';
import { toast } from '../../lib/toast.jsx';
import { usePortal } from '../context.jsx';
import { LoadFailure, Btn, Card, Chips, Field, Notice, PageHead, SchedulePicker, Skel, Empty, regionName, fmtDate } from '../ui.jsx';
import { cooldownHint, lastFamilyPost, nextFreePost } from './MyPosts.jsx';
import { postState } from '../PostCard.jsx';
import { SKILLED, NONSKILLED, RECIPIENTS, DURATIONS } from '../caregiver.jsx';
import { CARE, REGIONS, GROUPS } from '../../data/data.js';
import { swReady } from '../nav.js';

const BLANK = { title: '', body: '', region_key: '', town: '', care_types: [], recipient: 'Adult', duration: 'Long-term', schedule: {}, hours_per_week: '', start_date: '', pay_range: '' };

export default function PostEditor() {
  const settings = useSettings();
  const { id } = useParams();
  const { profile, extra } = useAuth();
  const { me, role, base, price } = usePortal();
  const navigate = useNavigate();
  const isAgency = role === 'agency';
  const path = base + (isAgency ? '/jobs' : '/requests');
  const [v, setV] = useState(null);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);

  const { data, loading, error: loadError, reload } = useAsync(async () => {
    const regions = isAgency ? await q(supabase.rpc('access_regions', { uid: me, plan_kind: 'agency' })) : REGIONS.map((r) => r.key);
    const post = id ? await q(supabase.from('posts').select('*').eq('id', id).eq('author_id', me).maybeSingle()) : null;
    // a family can post once every N days: check before they fill the form in
    // (the post log keeps deleted requests counting toward the cooldown)
    const mine = !id && !isAgency ? [...await q(supabase.from('posts').select('kind,status,created_at,expires_at').eq('author_id', me).eq('kind', role)), ...await lastFamilyPost(me, role)] : [];
    return { regions, post, mine };
  }, [id, me, role]);

  useEffect(() => {
    if (!data) return;
    if (data.post) setV({ ...BLANK, ...data.post, hours_per_week: data.post.hours_per_week ?? '', start_date: data.post.start_date || '', town: data.post.town || '', pay_range: data.post.pay_range || '' });
    // agencies start with a blank town (their office town is rarely where the job is)
    else {
      const family = role === 'family' && extra.family;
      const care = CARE.filter((c) => family?.care_types?.includes(c.key)).map((c) => c.key);
      setV({
        ...BLANK, care_types: care, recipient: family?.recipient || BLANK.recipient,
        duration: family?.duration || BLANK.duration,
        region_key: data.regions.includes(profile?.region_key) ? profile.region_key : data.regions.length === 1 ? data.regions[0] : '',
        town: isAgency ? '' : profile?.town || '',
      });
    }
  }, [data, profile, isAgency, role, extra.family]);

  if (loadError) return <LoadFailure retry={reload} />;
  if (loading || !v) return <Skel h={300} n={1} />;
  const isSw = role === 'socialworker';
  if (isSw && !id && !swReady(extra.socialworker)) return (
    <>
      <PageHead back={[path, 'Care requests']} title="Post a care request" />
      <Card><Empty icon="shieldCheck" title={`Upload your ${extra.socialworker?.credential === 'LCSW' ? 'license to practice' : 'college degree'} first`}
        body="Social workers can post care requests once their degree (MSW) or license (LCSW) is uploaded. It takes a minute, and you can post right after."
        action={<Btn to={base + '/verification'} icon="upload" variant="accent">Upload credential</Btn>} /></Card>
    </>
  );
  const cooldown = !id && !isAgency ? nextFreePost(data.mine, price('family_post_cooldown_days', 14)) : null;
  if (cooldown) return (
    <>
      <PageHead back={[path, 'My requests']} title="Post a care request" />
      <Card><Empty icon="hourglass" title={'Your next free request opens ' + fmtDate(cooldown.toISOString(), { weekday: 'long', month: 'long', day: 'numeric' })}
        body={`You can post one free request every ${price('family_post_cooldown_days', 14)} days. ${cooldownHint(data.mine.some((p) => p.status && postState(p)[0] === 'Open'))}`}
        action={<Btn to={path} icon="arrowL" variant="primary">Back to my requests</Btn>} /></Card>
    </>
  );
  if (id && !data.post) return <Card><Empty icon="lock" title="Post not found" action={<Btn to={path} icon="arrowL" variant="primary">Back</Btn>} /></Card>;
  const set = (patch) => { setV((x) => ({ ...x, ...patch })); setErrs((e) => { const n = { ...e }; Object.keys(patch).forEach((k) => delete n[k]); return n; }); };
  const editing = !!data.post;
  const flagAfter = price('post_edit_flag_after', 3);

  const validate = () => {
    const e = {};
    if (v.title.trim().length < 4) e.title = 'Give it a short title (at least 4 characters).';
    if (v.body.trim().length < 10) e.body = 'Add a few details (at least 10 characters).';
    if (!v.region_key) e.region_key = 'Choose the region.';
    if (!v.care_types.length) e.care_types = 'Pick at least one type of care.';
    if (/\b\d{3}[\s.-]?\d{3}[\s.-]?\d{4}\b|@\w+\.\w+/.test(v.body)) e.body = 'Please don’t include phone numbers or emails. Share them in private messages.';
    setErrs(e);
    return !Object.keys(e).length;
  };

  const save = async (ev) => {
    ev.preventDefault();
    if (!validate()) { toast.error('A few details are missing'); return; }
    setBusy(true);
    const payload = { title: v.title.trim(), body: v.body.trim(), region_key: v.region_key, town: v.town.trim(), care_types: v.care_types, recipient: v.recipient || '', duration: v.duration || '', schedule: v.schedule, hours_per_week: v.hours_per_week === '' ? '' : String(v.hours_per_week), start_date: v.start_date || '', pay_range: v.pay_range.trim() };
    let res;
    if (editing) {
      res = await supabase.from('posts').update({ ...payload, town: payload.town || null, recipient: payload.recipient || null, duration: payload.duration || null, hours_per_week: v.hours_per_week === '' ? null : +v.hours_per_week, start_date: v.start_date || null, pay_range: payload.pay_range || null }).eq('id', data.post.id).select('id').single();
    } else {
      res = await supabase.rpc('create_post', { p: { as: role, ...payload } });
    }
    setBusy(false);
    if (res.error) { toast.error(editing ? 'Couldn’t save changes' : 'Couldn’t post', errText(res.error)); return; }
    const newId = editing ? data.post.id : res.data;
    toast(editing ? 'Changes saved' : isAgency ? 'Job posted' : 'Request posted', editing ? '' : 'Caregivers in ' + regionName(v.region_key) + ' are being notified.');
    navigate(path + '/' + newId);
  };

  const regionOpts = ['li', 'nyc', 'up'].map((g) => [g, REGIONS.filter((r) => r.g === g && data.regions.includes(r.key))]).filter(([, rs]) => rs.length);

  return (
    <>
      <PageHead back={[path, isAgency ? 'Job posts' : isSw ? 'Care requests' : 'My requests']} title={editing ? 'Edit post' : isAgency ? 'Post a job' : 'Post a care request'}
        sub={isAgency ? 'Describe the role. Caregivers in the region get notified.' : isSw ? 'Describe the care a family you’re helping needs. Use the town and region where care happens; leave out the family’s name and address.' : 'Describe what you need. Your address is never shown, only your town and region.'} />
      {editing && !isAgency && (
        <Notice tone={data.post.edit_count + 1 >= flagAfter ? 'warn' : undefined} icon="info">
          {data.post.edit_count + 1 >= flagAfter ? <>This will be edit #{data.post.edit_count + 1}. Posts edited {flagAfter}+ times get a quick review by our team (it stays visible).</> : <>You can edit while the request is open. The region can’t be changed.</>}
        </Notice>
      )}
      <form className="grid-main" style={{ marginTop: 16 }} onSubmit={save} noValidate>
        <div className="stack">
          <Card title="The basics" icon="pen">
            <div className="pf">
              <Field label="Title" error={errs.title} hint={isAgency ? 'e.g. “Weekend HHA in Westchester”' : isSw ? 'e.g. “Afternoon companion for an 81-year-old client”' : 'e.g. “Afternoon companion for my mother, 81”'}>{(fid) => <input id={fid} className="pin" maxLength={120} value={v.title} onChange={(e) => set({ title: e.target.value })} aria-invalid={!!errs.title} autoFocus={window.matchMedia('(pointer: fine)').matches} />}</Field>
              <Field label="Details" error={errs.body} hint={isAgency ? 'Duties, required license or certification, shift pattern, experience and benefits. No phone numbers or emails.' : 'Routine, personality, pets, languages, anything that helps. No phone numbers or medical records.'}>{(fid) => (
                <><textarea id={fid} className="pta" style={{ minHeight: 160 }} maxLength={3000} value={v.body} onChange={(e) => set({ body: e.target.value })} aria-invalid={!!errs.body} /><div className="counter">{v.body.length} / 3000</div></>
              )}</Field>
              <div className="pf-row">
                <Field label="Region" error={errs.region_key} hint={editing && !isAgency ? 'Fixed for this request' : isAgency ? 'Only regions you subscribe to' : undefined}>{(fid) => (
                  <select id={fid} className="psel" value={v.region_key} onChange={(e) => set({ region_key: e.target.value })} disabled={editing && !isAgency} aria-invalid={!!errs.region_key}>
                    <option value="">Select a region</option>
                    {regionOpts.map(([g, rs]) => <optgroup key={g} label={GROUPS[g]}>{rs.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</optgroup>)}
                  </select>
                )}</Field>
                <Field label="Town or neighborhood" optional>{(fid) => <input id={fid} className="pin" maxLength={80} value={v.town} onChange={(e) => set({ town: e.target.value })} placeholder={isAgency ? 'Where the job is, e.g. Hauppauge' : 'e.g. Huntington'} />}</Field>
              </div>
            </div>
          </Card>
          <Card title="Type of care" icon="steth">
            <div className="pf">
              <div><div className="chip-group-label">Skilled care</div><Chips label="Skilled care" options={SKILLED} value={v.care_types} onChange={(x) => set({ care_types: x })} /></div>
              <div><div className="chip-group-label">Non-skilled care</div><Chips label="Non-skilled care" options={NONSKILLED} value={v.care_types} onChange={(x) => set({ care_types: x })} /></div>
              {errs.care_types && <div className="ph-err" role="alert">{errs.care_types}</div>}
              <div className="pf-row">
                <div className="pfield"><span className="pl">Care recipient</span><Chips label="Care recipient" multi={false} options={RECIPIENTS} value={v.recipient} onChange={(x) => set({ recipient: x })} /></div>
                <div className="pfield"><span className="pl">Duration</span><Chips label="Duration" multi={false} options={DURATIONS.map(([k]) => [k, k])} value={v.duration} onChange={(x) => set({ duration: x })} /></div>
              </div>
            </div>
          </Card>
          <Card title="Schedule" icon="cal">
            <p className="small muted" style={{ marginBottom: 14 }}>Tap Days, Evenings, Overnights or Live-in, then pick the days.</p>
            <SchedulePicker value={v.schedule} onChange={(s) => set({ schedule: s })} />
            <div className="pf-row" style={{ marginTop: 16 }}>
              {!isAgency && <Field label="Hours per week" optional>{(fid) => <input id={fid} className="pin" type="number" min="0" max="168" value={v.hours_per_week} onChange={(e) => set({ hours_per_week: e.target.value === '' ? '' : Math.max(0, Math.min(168, +e.target.value)) })} />}</Field>}
              {isAgency && <Field label="Pay" optional hint="e.g. $24–28 / hr">{(fid) => <input id={fid} className="pin" maxLength={60} value={v.pay_range} onChange={(e) => set({ pay_range: e.target.value })} />}</Field>}
              <Field label="Start date" optional>{(fid) => <input id={fid} className="pin" type="date" value={v.start_date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => set({ start_date: e.target.value })} />}</Field>
            </div>
          </Card>
        </div>
        <div className="stack" style={{ position: 'sticky', top: 'calc(var(--top-h) + 16px)' }}>
          <Card title={editing ? 'Save changes' : 'Ready to post?'} icon="send">
            <ul className="small" style={{ margin: '0 0 16px', paddingLeft: 18, color: 'var(--ink-2)', display: 'grid', gap: 6 }}>
              {isAgency ? (<><li>Visible to caregivers in the region.</li><li>Unlimited posts while you’re subscribed.</li><li>Open for 60 days; close it anytime.</li></>)
                : (<><li>Free. One request every {settings.family_post_cooldown_days} days.</li><li>Open for {settings.family_post_cooldown_days} days.</li><li>{settings.free_contacts_per_post} free contacts with this request.</li><li>Caregivers who message you first are always free.</li></>)}
            </ul>
            <div className="stack-sm">
              <Btn type="submit" variant="success" size="lg" icon="check" block loading={busy}>{editing ? 'Save changes' : isAgency ? 'Post job' : 'Post request'}</Btn>
              <Btn variant="ghost" block to={editing ? path + '/' + id : path}>Cancel</Btn>
            </div>
          </Card>
          <p className="small muted" style={{ padding: '0 4px' }}>Karing4Life connects you with caregivers but isn’t an agency or employer. Don’t share medical records in posts.</p>
        </div>
      </form>
    </>
  );
}
