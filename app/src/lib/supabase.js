import { createClient } from '@supabase/supabase-js';

// The publishable key is meant to be public: every table is protected by row-level security.
const URL = import.meta.env.VITE_SUPABASE_URL || 'https://xnbgrzwbqnyxzjbvjpbf.supabase.co';
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_hdmPK_8QQVvYU5k4bUlJ9A_yf9ujmdR';

// Scope the preference to this tab. Another tab signing in must never turn a
// temporary session into a persistent one on its next token refresh.
const AUTH = 'k4l-auth';
const safe = (f) => { try { return f(); } catch { return null; } };
const memory = new Map();
let remember = !safe(() => sessionStorage.getItem(AUTH)) && !safe(() => sessionStorage.getItem('k4l-temporary'));
export function setRemember(on) {
  remember = on;
  safe(() => on ? sessionStorage.removeItem('k4l-temporary') : sessionStorage.setItem('k4l-temporary', '1'));
}
const storage = {
  getItem: (key) => memory.get(key) ?? safe(() => (remember ? localStorage : sessionStorage).getItem(key)),
  setItem(key, value) {
    const saved = safe(() => {
      (remember ? localStorage : sessionStorage).setItem(key, value);
      return true;
    });
    if (saved) memory.delete(key);
    else memory.set(key, value);
  },
  removeItem(key) {
    memory.delete(key);
    safe(() => (remember ? localStorage : sessionStorage).removeItem(key));
  },
};

// Supabase broadcasts auth events to every open tab, including tabs that
// cannot see a sessionStorage token. Ignore events for a different session.
export function matchesStoredSession(session, allowRefresh = false) {
  const stored = safe(() => JSON.parse(storage.getItem(AUTH)));
  if (allowRefresh && session?.user?.id && stored?.user?.id === session.user.id) return true;
  return (stored?.access_token ?? null) === (session?.access_token ?? null);
}

// Capture the callback before Supabase removes its fragment and React lazy-loads
// the reset page. An existing login or another tab's recovery event is unrelated.
function recoveryCallback() {
  if (typeof window === 'undefined' || window.location?.pathname !== '/reset-password') return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  return params.get('type') === 'recovery' && !params.has('error') ? params.get('access_token') : null;
}
let recoveryToken = recoveryCallback();

export const supabase = createClient(URL, KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: AUTH, storage },
});

export function isRecoverySession(session) {
  return !!recoveryToken && session?.access_token === recoveryToken && matchesStoredSession(session);
}

export function endRecovery() {
  recoveryToken = null;
}

export async function googleEnabled(signal) {
  const r = await fetch(URL + '/auth/v1/settings', { headers: { apikey: KEY }, signal });
  return r.ok && (await r.json()).external?.google === true;
}

/** Turns a Supabase/Postgres error into a sentence a member can read. */
export function errText(e) {
  if (!e) return '';
  const m = (e.message || String(e)).replace(/^QUOTA:\s*/, '');
  if (/Invalid login credentials/i.test(m)) return 'That email and password don’t match an account.';
  if (/captcha/i.test(m)) return 'The security check didn’t go through. Please refresh the page and try again.';
  if (/JWT|token/i.test(m)) return 'Your session expired. Please sign in again.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Can’t reach the server. Check your connection and try again.';
  if (/violates check constraint/i.test(m)) return 'One of the fields isn’t in the right format.';
  if (/row-level security|permission denied/i.test(m)) return 'You don’t have permission to do that.';
  return m;
}
export const isQuotaError = (e) => /^QUOTA:/.test(e?.message || '');

/** Throws on error, returns data. */
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}
