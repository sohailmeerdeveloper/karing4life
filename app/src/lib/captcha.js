/* Cloudflare Turnstile: proves a real person is using a form before Supabase sends an email
   or checks a password (sign-up, sign-in, forgot password, resend confirmation, the
   "confirm it's you" code). Usually invisible; if Cloudflare is unsure it shows a small
   box at the bottom of the screen to tick.

     const { error } = await supabase.auth.signInWithPassword({ email, password, options: { ...(await captcha()) } });

   Returns {} while TURNSTILE_SITE_KEY is empty, so nothing changes until the key is set.
   Supabase checks the token only once "Enable CAPTCHA protection" is on (Auth → Attack Protection). */
import { TURNSTILE_SITE_KEY } from './config.js';

let loading = null;
function load() {
  if (window.turnstile) return Promise.resolve();
  loading ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => res();
    s.onerror = () => { loading = null; s.remove(); rej(new Error('Couldn’t load the security check. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return loading;
}

/* Renders one Turnstile check. If Cloudflare wants a tick, a short line above the box says so,
   so the visitor isn't left watching a "Signing in…" button (QA R5 F7). */
function solve() {
  return load().then(() => new Promise((res, rej) => {
    const box = document.createElement('div');
    box.className = 'cf-check';
    const note = document.createElement('p');
    note.className = 'cf-note';
    note.textContent = 'Quick security check: tick the box to continue.';
    const slot = document.createElement('div');
    box.appendChild(slot);
    document.body.appendChild(box);
    let id = null;
    const done = (fn, v) => { clearTimeout(timer); setTimeout(() => { try { window.turnstile.remove(id); } catch { /* already gone */ } box.remove(); }, 0); fn(v); };
    const fail = () => done(rej, new Error('The security check didn’t finish. Please try again.'));
    const timer = setTimeout(fail, 120000);
    id = window.turnstile.render(slot, {
      sitekey: TURNSTILE_SITE_KEY,
      appearance: 'interaction-only',      // invisible unless Cloudflare needs a tick
      action: 'auth',
      callback: (token) => done(res, { captchaToken: token }),
      'before-interactive-callback': () => box.prepend(note),
      'after-interactive-callback': () => note.remove(),
      'error-callback': fail,
      'expired-callback': fail,
      'timeout-callback': fail,
    });
  }));
}

/* A token is good for 5 minutes and one use. prepareCaptcha() starts one in the background when a
   form opens, so pressing the button doesn't wait 1–3 s for Cloudflare. */
let ready = null;   // { p: Promise, at: ms }
const FRESH_MS = 240000;
export function prepareCaptcha() {
  if (!TURNSTILE_SITE_KEY) return;
  if (ready && Date.now() - ready.at < FRESH_MS) return;
  const p = solve();
  p.catch(() => { if (ready?.p === p) ready = null; });
  ready = { p, at: Date.now() };
}

/** Gets a fresh one-time token. Resolves to { captchaToken } (or {} when Turnstile is off). */
export async function captcha() {
  if (!TURNSTILE_SITE_KEY) return {};
  const pre = ready; ready = null;
  if (pre && Date.now() - pre.at < FRESH_MS) {
    try { return await pre.p; } catch { /* the background check failed: run a new one below */ }
  }
  return solve();
}
