/* Launch switches.
   PRELAUNCH = true → nobody can create an account; sign-up and failed sign-ins open the
   "launching soon" email popup instead. Only existing accounts (the demo login) get in.
   Set to false on launch day (and turn on "Allow new users to sign up" in Supabase Auth). */
export const PRELAUNCH = false;
// Show the email signup popup to new visitors while test account registration stays open.
export const SHOW_WAITLIST_POPUP = true;
export const SUPPORT_EMAIL = 'support@karing4life.com';

/* Cloudflare Turnstile site key (public). Empty = no bot check. See src/lib/captcha.js. */
export const TURNSTILE_SITE_KEY = '0x4AAAAAAGtsxYo_L21IyF_L';
