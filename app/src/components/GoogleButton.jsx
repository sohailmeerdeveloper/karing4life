import { useEffect, useState } from 'react';
import { googleEnabled, setRemember, supabase } from '../lib/supabase.js';
import { PRELAUNCH } from '../lib/config.js';
import { openPrelaunch } from '../lib/prelaunch.js';
import { toast } from '../lib/toast.jsx';

export function GoogleButton({ role, remember = true, next }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    googleEnabled(controller.signal).then(setEnabled).catch(() => {});
    return () => controller.abort();
  }, []);
  const go = async () => {
    if (PRELAUNCH) { openPrelaunch(role ? 'signup' : 'signin'); return; }
    setBusy(true);
    try {
      if (!(await googleEnabled())) throw new Error('Google unavailable');
      setRemember(remember);
      const redirect = new URL(next?.startsWith('/portal/') ? next : '/portal', window.location.origin);
      if (role) redirect.searchParams.set('signup', role);
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect.href } });
      if (error) throw error;
    } catch {
      setBusy(false);
      toast.error('Google sign-in is unavailable', 'Please use your email or try again later.');
    }
  };
  if (!enabled) return <div className="google-slot" />;
  return (
    <div className="google-slot">
      <button type="button" className="btn btn-ghost btn-block google-btn" onClick={go} disabled={busy}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
          <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
          <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1z" />
          <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
        </svg>
        Continue with Google
      </button>
      <div className="sc-divider">or with email</div>
    </div>
  );
}
