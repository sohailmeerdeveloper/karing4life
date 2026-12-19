import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useTitle } from '../lib/hooks.js';
import { LogoImg } from '../components/bits.jsx';
import { PwToggle } from '../components/PwToggle.jsx';
import { toast } from '../lib/toast.jsx';
import { supabase, errText, setRemember } from '../lib/supabase.js';
import { captcha, prepareCaptcha } from '../lib/captcha.js';
import { EMAIL_RE } from '../lib/waitlist.js';
import { useAuth } from '../lib/auth.jsx';
import { PRELAUNCH } from '../lib/config.js';
import { openPrelaunch } from '../lib/prelaunch.js';
import { GoogleButton } from '../components/GoogleButton.jsx';

export default function SigninPage() {
  useTitle('Sign in · Karing4Life');
  const { next, forgot: forgotParam, google } = useQuery();
  const navigate = useNavigate();
  const { user, ready } = useAuth();
  const [remember, setKeep] = useState(true);
  const [forgot, setForgot] = useState(forgotParam === '1');
  const [unconfirmed, setUnconfirmed] = useState('');   // email that signed in before confirming
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(google === 'failed' ? 'Sign-in was canceled or the link expired. Please try again or use your email.' : '');
  const [fpErr, setFpErr] = useState('');
  const [fpBusy, setFpBusy] = useState(false);   // forgot password: security check + request in flight   // forgot-password field error, shown under the field like /join
  const fpRef = useRef(null);
  // only our own pages (e.g. /portal/…, /kommunity), never another site or the auth pages themselves
  const dest = next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') && !/^\/(signin|join)\b/.test(next) ? next : '/portal';

  useEffect(() => { if (ready && user && !busy) navigate(dest, { replace: true }); }, [ready, user, busy, dest, navigate]);
  // start the Cloudflare check while they type, so "Sign in" doesn't wait for it (QA R5 F7)
  useEffect(() => { if (ready && !user) prepareCaptcha(); }, [ready, user]);

  const onSubmit = async (e) => {
    e.preventDefault();
    const em = e.currentTarget.elements.sEmail, pw = e.currentTarget.elements.sPw;
    setErr('');
    if (!em.value.trim() || !pw.value) { (em.value ? pw : em).focus(); setErr('Enter your email and password.'); return; }
    if (!EMAIL_RE.test(em.value.trim())) { em.focus(); setErr('That doesn’t look like an email address.'); return; }
    setBusy(true);
    let cap;
    try { cap = await captcha(); } catch (err) { setBusy(false); setErr(err.message); return; }
    setRemember(remember);
    const { data, error } = await supabase.auth.signInWithPassword({ email: em.value.trim(), password: pw.value, options: cap });
    if (error && /email not confirmed/i.test(error.message)) {
      setBusy(false); setUnconfirmed(em.value.trim());
      setErr('Please confirm your email first. We sent you a link when you signed up.'); return;
    }
    if (error) {
      setBusy(false);
      setErr(/Invalid login credentials/i.test(error.message) ? 'Incorrect email or password.' : errText(error) || 'Couldn’t sign you in. Please try again.');
      pw.value = ''; pw.focus(); prepareCaptcha(); return;
    }
    const { data: p } = await supabase.from('profiles').select('status').eq('id', data.user.id).maybeSingle();
    if (p?.status === 'suspended') {
      await supabase.auth.signOut({ scope: 'local' }); setBusy(false);
      setErr('This account is suspended. Contact us if you think this is a mistake.'); return;
    }
    toast('Welcome back');
    setBusy(false); // Navigate only after AuthProvider has accepted this tab’s session.
  };
  const resendConfirm = async () => {
    let cap;
    try { cap = await captcha(); } catch (err) { toast.error('Couldn’t send the link', err.message); return; }
    const { error } = await supabase.auth.resend({ type: 'signup', email: unconfirmed, options: { ...cap, emailRedirectTo: window.location.origin + '/portal' } });
    if (error && (error.status === 429 || /rate limit|seconds/i.test(error.message))) { toast.error('Please wait a moment', 'You can ask for another link in a minute.'); return; }
    if (error) { toast.error('Couldn’t send the link', errText(error)); return; }
    toast('Confirmation link sent', 'Check your inbox (and spam folder) for an email from Karing4Life.'); setUnconfirmed('');
  };
  const sendReset = async () => {
    const v = fpRef.current;
    if (!v.value.trim()) { v.focus(); setFpErr('Enter your email. We’ll send the reset link there.'); return; }
    if (!EMAIL_RE.test(v.value.trim())) { v.focus(); setFpErr('That doesn’t look like an email address. Check it and try again.'); return; }
    setFpErr('');
    if (fpBusy) return;
    setFpBusy(true);
    let cap;
    try { cap = await captcha(); } catch (err) { setFpBusy(false); toast.error('Couldn’t send the link', err.message); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(v.value.trim(), { ...cap, redirectTo: window.location.origin + '/reset-password' });
    setFpBusy(false);
    if (error && (error.status === 429 || /rate limit/i.test(error.message))) { toast.error('Too many requests', 'Please wait a few minutes before asking for another link.'); return; }
    if (error && /fetch|network/i.test(error.message)) { toast.error('Couldn’t send the link', 'Check your connection and try again.'); return; }
    if (error) { toast.error('Couldn’t send the link', errText(error)); return; }
    toast('Check your inbox', 'If that email has an account, a reset link is on its way.'); setForgot(false);
  };
  return (
    <section className="auth-wrap screen">
      <div className="container">
        <div className="signin-card">
          <div className="sc-logo"><LogoImg alt="Karing4Life logo" width="72" height="72" /></div>
          <h1>Welcome back</h1>
          <p className="sc-sub">Sign in to your Karing4Life account.</p>
          <GoogleButton remember={remember} next={dest} />
          <form id="signinForm" onSubmit={onSubmit} style={{ display: 'grid', gap: '16px' }} noValidate>
            <div className="field"><label htmlFor="sEmail">Email</label><input className="input" id="sEmail" type="email" inputMode="email" autoComplete="username" required /></div>
            <div className="field">
              <label htmlFor="sPw">Password</label>
              <div className="pw-wrap">
                <input className="input" id="sPw" type="password" autoComplete="current-password" required />
                <PwToggle target="sPw" />
              </div>
            </div>
            <div className="sc-row">
              <label className="check" style={{ fontSize: '14px' }}><input type="checkbox" id="sKeep" checked={remember} onChange={(e) => setKeep(e.target.checked)} />Keep me signed in</label>
              <button type="button" className="link-btn" id="forgotLink" aria-expanded={forgot} aria-controls="forgotPanel" onClick={() => { setForgot(!forgot); if (!forgot) setTimeout(() => fpRef.current?.focus(), 50); }}>Forgot password?</button>
            </div>
            <div className={'forgot-panel' + (forgot ? ' open' : '')} id="forgotPanel">
              <p className="small" style={{ color: 'var(--ink-2)' }}>Enter your email and we'll send a reset link.</p>
              <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                <label className="sr-only" htmlFor="fpEmail">Email for password reset</label>
                <input ref={fpRef} className="input" id="fpEmail" type="email" placeholder="you@example.com" style={{ height: '44px' }}
                  aria-invalid={fpErr ? 'true' : undefined} aria-describedby={fpErr ? 'fpEmail-err' : undefined} onInput={() => fpErr && setFpErr('')} />
                <button className="btn btn-primary btn-sm" type="button" id="fpSend" onClick={sendReset} disabled={fpBusy} aria-busy={fpBusy || undefined} style={{ '--bh': '44px' }}>{fpBusy ? 'Sending…' : 'Send link'}</button>
              </div>
              {fpErr && <div className="field-err" id="fpEmail-err" role="alert">{fpErr}</div>}
            </div>
            {err && <p className="form-err" role="alert">{err}{PRELAUNCH && err.startsWith('Incorrect') && <> New here? Accounts open at launch. <button type="button" className="link-btn" onClick={() => openPrelaunch('signup', document.getElementById('sEmail').value.trim())}>Get notified</button></>}{unconfirmed && <> <button type="button" className="link-btn" onClick={resendConfirm}>Resend the confirmation email</button></>}</p>}
            <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
          <div className="sc-divider">New to Karing4Life?</div>
          <a className="btn btn-ghost btn-block" href="/join">Create a free account</a>
        </div>
      </div>
    </section>
  );
}
