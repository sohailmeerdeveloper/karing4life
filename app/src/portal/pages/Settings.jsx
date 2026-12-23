import { useRef, useState } from 'react';
import { useAuth } from '../../lib/auth.jsx';
import { supabase, q, errText } from '../../lib/supabase.js';
import { toast } from '../../lib/toast.jsx';
import { RegionOptions } from '../../components/bits.jsx';
import { Avatar, Btn, Card, Field, PageHead, Switch, confirm } from '../ui.jsx';
import { usePortal } from '../context.jsx';
import { useAsync } from '../../lib/useAsync.js';
import { compressImage, PRESETS } from '../../lib/media.js';
import { verifyIdentity } from '../VerifyCode.jsx';

export async function uploadAvatar(me, file) {
  // shrink to 512 px WebP first (a phone photo goes from ~4 MB to ~40 KB)
  const { blob, type, ext } = await compressImage(file, PRESETS.avatar);
  const path = `${me}/avatar-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('avatars').upload(path, blob, { contentType: type, cacheControl: '31536000' });
  if (error) throw error;
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

/** Deletes this member's old photos/logos, keeping the ones still in use. */
export async function pruneAvatars(me, keepUrls) {
  const keep = new Set(keepUrls.filter(Boolean).map((u) => decodeURIComponent(u.split('/avatars/')[1] || '')));
  const { data } = await supabase.storage.from('avatars').list(me, { limit: 100 });
  const old = (data || []).map((f) => `${me}/${f.name}`).filter((p) => !keep.has(p));
  if (old.length) await supabase.storage.from('avatars').remove(old);
}

export default function Settings() {
  const { profile, user, extra, refresh, signOut } = useAuth();
  const { me, role } = usePortal();
  const [name, setName] = useState(profile?.full_name || '');
  const [town, setTown] = useState(profile?.town || '');
  const [region, setRegion] = useState(profile?.region_key || '');
  const [prefs, setPrefs] = useState(profile?.settings || {});
  const [pw, setPw] = useState({ a: '', b: '' });
  const [busy, setBusy] = useState('');
  const [newEmail, setNewEmail] = useState(null);   // null = not editing
  const emailRef = useRef(null);

  const saveProfile = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) { toast.error('Add your name', 'At least 2 characters.'); return; }
    setBusy('profile');
    const { error } = await supabase.from('profiles').update({ full_name: name.trim(), town: town.trim() || null, region_key: region || null }).eq('id', me);
    setBusy('');
    if (error) { toast.error('Couldn’t save', errText(error)); return; }
    await refresh(); toast('Profile saved');
  };
  const savePrefs = async (k, v) => {
    if (busy === 'prefs') return;
    setBusy('prefs');
    const next = { ...prefs, guides: profile?.settings?.guides, [k]: v }; setPrefs(next);   // keep the account's tour flags
    const { error } = await supabase.from('profiles').update({ settings: next }).eq('id', me);
    setBusy('');
    if (error) { setPrefs(prefs); toast.error('Couldn’t save', errText(error)); } else toast('Preferences updated');
  };
  const onAvatar = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setBusy('avatar');
    try {
      const url = await uploadAvatar(me, f);
      await q(supabase.from('profiles').update({ avatar_url: url }).eq('id', me).select('id').single());
      pruneAvatars(me, [url, extra.agency?.logo_url]).catch(() => {});
      await refresh(); toast('Photo updated');
    } catch (err) { toast.error('Upload failed', errText(err)); }
    setBusy('');
  };
  const removeAvatar = async () => {
    if (!(await confirm({ title: 'Remove your photo?', body: 'Your initials will show instead.', confirm: 'Remove photo' }))) return;
    const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', me).select('id').single();
    if (error) { toast.error('Couldn’t remove photo', errText(error)); return; }
    pruneAvatars(me, [extra.agency?.logo_url]).catch(() => {});
    await refresh(); toast('Photo removed');
  };
  const changePw = async (e) => {
    e.preventDefault();
    if (pw.a.length < 8 || !(/[A-Za-z]/.test(pw.a) && /\d/.test(pw.a))) { toast.error('Password too weak', 'Use at least 8 characters, with letters and numbers.'); return; }
    if (pw.a !== pw.b) { toast.error('Passwords don’t match'); return; }
    setBusy('pw');
    if (!(await verifyIdentity({ email: user.email, action: 'change your password' }))) { setBusy(''); setPw({ a: '', b: '' }); return; }
    const { error } = await supabase.auth.updateUser({ password: pw.a });
    setBusy('');
    if (error) { toast.error('Couldn’t change password', errText(error)); return; }
    setPw({ a: '', b: '' }); toast('Password changed');
  };
  const changeEmail = async (e) => {
    e.preventDefault();
    const to = (newEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { toast.error('Check the email address'); return; }
    if (to === (user.email || '').toLowerCase()) { toast.error('That’s already your email'); return; }
    setBusy('email');
    if (!(await verifyIdentity({ email: user.email, action: 'change your sign-in email' }))) { setBusy(''); return; }
    const { error } = await supabase.auth.updateUser({ email: to }, { emailRedirectTo: window.location.origin + '/portal' });
    setBusy('');
    if (error) { toast.error('Couldn’t change email', errText(error)); return; }
    setNewEmail(null);
    toast('Almost done', `We sent a confirmation link to ${to} and to your current address. Click both to finish the change.`);
  };
  const { data: pending, loading, error: unavailable, reload } = useAsync(() =>
    q(supabase.from('deletion_requests').select('requested_at,processing').eq('user_id', me).maybeSingle()), [me]);
  const requestDelete = async () => {
    const withdraw = !!pending;
    if (!withdraw && !(await confirm({
      title: 'Request permanent deletion?',
      body: 'Confirm with a code sent to your email. Our team will review billing before removing all your roles, posts, conversations and uploads. You can withdraw until processing starts. After deletion, you must wait seven days to register again with this email.',
      confirm: 'Send verification code',
    }))) return;
    setBusy('delete');
    try {
      if (!withdraw && !(await verifyIdentity({ email: user.email, action: 'request permanent account deletion' }))) return;
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user.id !== me) throw new Error();
      await q(supabase.rpc('set_deletion_request', { withdraw }));
      toast(withdraw ? 'Request withdrawn' : 'Deletion requested', withdraw ? 'Your account will stay open.' : 'Track your request here in Settings.');
    } catch {
      toast.error('Change not confirmed', 'Check the status below or contact support@karing4life.com.');
    } finally {
      await reload();
      setBusy('');
    }
  };

  return (
    <>
      <PageHead title="Settings" sub="Your account, photo, notifications and password." />
      <div className="grid-2">
        <div className="stack">
          <Card title="Your details" icon="user">
            <div className="flex" style={{ marginBottom: 18, gap: 16 }}>
              <Avatar name={profile?.full_name} url={profile?.avatar_url} size="lg" />
              <div className="flex flex-wrap" style={{ gap: 8 }}>
                <label className="pb pb-soft pb-sm" style={{ cursor: 'pointer' }}>
                  {busy === 'avatar' ? 'Uploading…' : profile?.avatar_url ? 'Change photo' : 'Upload photo'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onAvatar} />
                </label>
                {profile?.avatar_url && <Btn size="sm" variant="soft-danger" onClick={removeAvatar}>Remove</Btn>}
              </div>
            </div>
            <form className="pf" onSubmit={saveProfile}>
              <Field label="Full name">{(id) => <input id={id} className="pin" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />}</Field>
              <Field label="Email" hint={newEmail === null ? 'The email you sign in with.' : 'We’ll ask you to confirm with a code, then send a link to both addresses.'}>{(id) => newEmail === null
                ? <div className="email-change"><input id={id} className="pin" value={user?.email || ''} disabled /><Btn variant="ghost" onClick={() => { setNewEmail(''); setTimeout(() => emailRef.current?.focus(), 30); }}>Change</Btn></div>
                : <div className="email-change"><input id={id} className="pin" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} ref={emailRef} placeholder="New email address" autoComplete="email"
                    onKeyDown={(e) => { if (e.key === 'Enter') changeEmail(e); if (e.key === 'Escape') setNewEmail(null); }} />
                    <Btn variant="success" loading={busy === 'email'} onClick={changeEmail}>Save</Btn><Btn variant="ghost" onClick={() => setNewEmail(null)}>Cancel</Btn></div>}</Field>
              <div className="pf-row">
                <Field label="Town or city" optional>{(id) => <input id={id} className="pin" value={town} onChange={(e) => setTown(e.target.value)} maxLength={80} />}</Field>
                <Field label="Home region" optional>{(id) => <select id={id} className="psel" value={region} onChange={(e) => setRegion(e.target.value)}><RegionOptions any="Select a region" /></select>}</Field>
              </div>
              <div className="pf-actions"><Btn type="submit" variant="success" icon="check" loading={busy === 'profile'}>Save changes</Btn></div>
            </form>
          </Card>
          <Card title="Password" icon="key">
            <form className="pf" onSubmit={changePw}>
              <div className="pf-row">
                <Field label="New password">{(id) => <input id={id} type="password" className="pin" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} autoComplete="new-password" minLength={8} />}</Field>
                <Field label="Repeat it">{(id) => <input id={id} type="password" className="pin" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} autoComplete="new-password" />}</Field>
              </div>
              <div className="pf-actions"><Btn type="submit" variant="success" icon="check" loading={busy === 'pw'} disabled={!pw.a}>Update password</Btn></div>
            </form>
          </Card>
        </div>
        <div className="stack">
          <Card title="Email notifications" icon="mail">
            <div className="set-row"><div><strong>New messages</strong><span className="sub">Email me once for each message that stays unread for at least two minutes.</span></div><Switch disabled={!!busy} checked={prefs.email_messages !== false} onChange={(v) => savePrefs('email_messages', v)} /></div>
            {role === 'caregiver' && <div className="set-row"><div><strong>New posts in my regions</strong><span className="sub">Care requests and jobs where you work</span></div><Switch disabled={!!busy} checked={prefs.email_posts !== false} onChange={(v) => savePrefs('email_posts', v)} /></div>}
            <div className="set-row"><div><strong>Billing</strong><span className="sub">Receipts, trial reminders, failed payments</span></div><Switch disabled={!!busy} checked={prefs.email_billing !== false} onChange={(v) => savePrefs('email_billing', v)} /></div>
          </Card>
          <Card title="Account" icon="settings">
            <div className="set-row"><div><strong>Sign out</strong><span className="sub">On this device</span></div><Btn variant="ghost" icon="logout" onClick={signOut}>Sign out</Btn></div>
            {profile?.roles?.includes('admin') ? (
              <div className="set-row"><div><strong>Administrator account</strong>
                <span className="sub">Transfer administrative duties and have the admin role removed before requesting deletion. Contact support@karing4life.com for help.</span>
              </div></div>
            ) : (
            <div className="set-row"><div><strong>{pending ? 'Deletion requested' : 'Delete account'}</strong>
              <span className="sub" role="status">{unavailable ? 'Unable to check status. Contact support@karing4life.com.' : loading ? 'Checking status…' :
                pending?.processing ? 'Processing. Contact support@karing4life.com for help.' :
                pending ? 'Requested ' + new Date(pending.requested_at).toLocaleDateString() + '. Your account stays active during review. We aim to complete requests within seven days.' :
                'Request permanent removal of your account and data.'}</span></div>
              {!pending?.processing && <Btn variant={pending ? 'ghost' : 'soft-danger'} disabled={!!busy || loading} onClick={unavailable ? () => reload() : requestDelete}>{unavailable ? 'Retry' : pending ? 'Withdraw request' : 'Delete…'}</Btn>}
            </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
