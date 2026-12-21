/* "Confirm it's you" step for sensitive changes (password, sign-in email).
   The member fills in the change first; only when they press Save do we email a one-time code
   and ask for it here. The change is made only after Supabase accepts the code.

     if (!(await verifyIdentity({ email: user.email, action: 'change your password' }))) return;

   The code arrives in the Supabase "Magic link" email (our template shows it as a code). */
import { useEffect, useRef, useState } from 'react';
import { supabase, errText } from '../lib/supabase.js';
import { captcha, prepareCaptcha } from '../lib/captcha.js';
import { Btn, Modal, PIcon } from './ui.jsx';

let open = null;
export function verifyIdentity(opts) { return new Promise((res) => (open ? open({ ...opts, res }) : res(false))); }

const RESEND_AFTER = 60;
const mask = (e = '') => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '•'.repeat(Math.min(b.length, 6)) + c);

export function VerifyCodeHost() {
  const [req, setReq] = useState(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [state, setState] = useState('');          // 'sending' | 'checking' | ''
  const [wait, setWait] = useState(0);
  const input = useRef(null);
  useEffect(() => { open = (r) => { setReq(r); setCode(''); setErr(''); send(r.email); }; return () => { open = null; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  async function send(email) {
    if (wait > 0) { setErr('Use the previous code or wait to resend.'); return; }
    setState('sending'); setErr('');
    let cap;
    try { cap = await captcha(); } catch (e) { setState(''); setErr(e.message); return; }
    const { error } = await supabase.auth.signInWithOtp({ email, options: { ...cap, shouldCreateUser: false } });
    setState('');
    if (error) {
      const limited = error.status === 429 || /rate|seconds/i.test(error.message);
      setErr(limited ? 'Please wait a minute before asking for another code.' : errText(error));
      if (limited) setWait(RESEND_AFTER);      // keep the 60s wait even when Supabase refused the send
      return;
    }
    setWait(RESEND_AFTER);
    prepareCaptcha();   // a resend after the 60 s wait then goes out at once
    setTimeout(() => input.current?.focus(), 60);
  }
  const close = (ok) => { req?.res(ok); setReq(null); };
  const submit = async (e) => {
    e?.preventDefault();
    if (state) return;
    const token = code.replace(/\D/g, '');
    if (token.length < 6) { setErr('Enter the code from the email.'); return; }
    setState('checking'); setErr('');
    const { error } = await supabase.auth.verifyOtp({ email: req.email, token, type: 'email' });
    setState('');
    if (error) { setErr(/expired|invalid/i.test(error.message) ? 'That code isn’t right or has expired. Check the email or send a new one.' : errText(error)); return; }
    close(true);
  };

  return (
    <Modal open={!!req} onClose={() => close(false)} size="sm"
      footer={<>
        <Btn variant="ghost" onClick={() => close(false)}>Cancel</Btn>
        <Btn variant="success" icon="check" loading={state === 'checking'} disabled={!!state} onClick={submit}>Confirm</Btn>
      </>}>
      {req && (
        <form onSubmit={submit}>
          <div className="confirm-ic info"><PIcon name="mail" /></div>
          <h2 className="confirm-t">Confirm it’s you</h2>
          <p className="confirm-s">
            {state === 'sending' ? 'Sending a code to ' : 'Verification email address: '}<strong>{mask(req.email)}</strong>.
            {' '}Enter it below to {req.action || 'confirm this change'}.
          </p>
          <label className="sr-only" htmlFor="vc-code">Verification code</label>
          <input id="vc-code" ref={input} className="pin vc-code" inputMode="numeric" autoComplete="one-time-code" maxLength={10}
            placeholder="Code" value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '')); setErr(''); }} />
          {err && <p className="vc-err" role="alert">{err}</p>}
          <p className="vc-help">
            No email? Check spam, or{' '}
            <button type="button" className="link-btn" disabled={wait > 0 || state === 'sending'} onClick={() => send(req.email)}>
              {wait > 0 ? `send a new code in ${wait}s` : 'send a new code'}
            </button>.
          </p>
        </form>
      )}
    </Modal>
  );
}
