# Karing4Life backend

Everything runs on **Supabase** (database, sign-in, file storage, live chat) and **Vercel**
(the website plus two small server functions). Emails go out through **Resend**.

## What's built

| Area | Where |
|---|---|
| Sign up with email verification, sign in, "keep me signed in", sign out | `src/pages/JoinPage.jsx`, `SigninPage.jsx`, `src/lib/auth.jsx` |
| Google sign-in | `src/components/GoogleButton.jsx` (Supabase Google provider) |
| Password reset, resend confirmation email | `SigninPage.jsx`, `ResetPage.jsx` |
| 5 account types (family, social worker, caregiver, agency, admin) and region-based access | `supabase/platform_schema.sql`: `has_role()`, `access_regions()`, row-level security on every table |
| Profiles, verification documents, admin review | `profiles`, `*_profiles`, `verification_documents` tables; `portal/admin/*` |
| Family / social-worker requests open 14 days, one per 14 days | `create_post()` |
| Contact quotas (10 per request + packs) | `contact_quotas`, `start_conversation()` |
| Caregiver search | `search_caregivers()` |
| Real-time chat, block, report | `messages`, `conversations`, Supabase Realtime |
| **Encrypted messages** | `supabase/security_and_scale.sql`, `src/lib/chat.js` |
| **Photo compression before upload** | `src/lib/media.js` |
| Admin tools: users, verification queue, reports, posts, logs, stats | `src/portal/admin/` |
| **Auth emails** (confirm, magic link, reset, email change, invite, code, security alerts) | `supabase/email-templates/` |
| **Welcome email** (sent once, per account type) | `api/welcome.js` |
| License renewal reminders + daily new-requests email (9:00) | `api/daily-emails.js`, `api/_lib/license.js`, `api/_lib/notify.js` |
| New message / verification emails (every 2 min) | `api/notify-emails.js`, `supabase/email_notifications.sql` |

## How your data is protected

- **Passwords** are never stored. Supabase Auth keeps only a bcrypt hash (one-way: it can't be
  turned back into the password, not even by us or by someone who copies the database).
- **Messages** are encrypted with AES-256 before they are written. The key lives in Supabase Vault
  and never leaves the database. The table, backups and exports hold unreadable bytes; only the two
  people in a conversation get plain text (and an admin opening a reported chat, which is logged).
  Notifications never include message text. This costs nothing extra (built into Supabase).
  It is *server-side* encryption, not end-to-end: a project owner with full database access could
  in principle decrypt, which is also what lets admins investigate abuse reports.
- **Emails and everything else** sit in Supabase's encrypted disks (AES-256 at rest) and travel over
  HTTPS/TLS. Every table has row-level security, so members can only read their own rows; other
  members' names come through `member_cards()`, which shows only what's needed.
- **Uploads**: ID/license files are in a private bucket (only the owner and admins, through 2-minute
  links). Photos are re-encoded in the browser, which also strips GPS location from phone photos.

## Built for traffic

- Security rules run once per request instead of once per row (`(select auth.uid())` rewrite).
- Indexes on every hot lookup (inbox, unread badges, rate limits, feeds, admin queues).
- Photos shrink ~90–95% before upload (a 4.9 MB phone photo → ~300 KB document, ~5 KB avatar), so
  storage and bandwidth last far longer. Old avatars are deleted when replaced.
- The website itself is static files on Vercel's CDN, so page views don't touch the database.
- **Plan note:** Supabase Free allows 200 simultaneous live-chat connections. For 1,000 people online
  at once, use **Supabase Pro** ($25/mo: 500 connections, more as needed, 8 GB database, 100 GB files,
  daily backups). That's the only thing standing between this build and 1,000+ concurrent users.

## Go-live checklist

### 1. Database (once)
Supabase → **SQL Editor** → New query → paste `supabase/security_and_scale.sql` → **Run**.
Then the same for `supabase/email_notifications.sql` (email notifications).
Then check it: `node scripts/backendtest.mjs` (should end with `0 failed`).
The website works both before and after this step, so the order with the deploy doesn't matter.

### 2. Resend (emails)
1. Create an account at resend.com → **Domains** → add `mail.karing4life.com` → add the DNS records it
   shows (SPF, DKIM, and the MX for bounces) where the domain's DNS is managed → wait for *Verified*.
2. **API Keys** → create one with *Sending access*.

### 3. Supabase → Authentication
- **Emails → SMTP Settings** → enable custom SMTP:
  host `smtp.resend.com`, port `465`, username `resend`, password = the Resend API key,
  sender email `hello@mail.karing4life.com`, sender name `Karing4Life`.
  (Without this Supabase sends only ~2 emails an hour, from its own address.)
- **Emails → Templates**: for each template paste the subject and the HTML file listed in
  `supabase/email-templates/SUBJECTS.md`. Under **Security**, turn on *Password changed*,
  *Email address changed* and *Identity linked* and paste those too.
  Preview them all: open `supabase/email-templates/_preview.html` in a browser.
- **Sign In / Providers → Email**: *Confirm email* ON, *Secure email change* ON,
  minimum password length 8 with letters + digits. On Pro, also turn on *Leaked password protection*.
- **URL Configuration**: Site URL `https://www.karing4life.com`; Redirect URLs `https://www.karing4life.com/**` and `https://karing4life.com/**`.
- **Rate Limits**: emails sent per hour → 100 (after custom SMTP is on).

### 4. Vercel → Project → Settings → Environment Variables (Production)
| Name | Value |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API keys → secret key |
| `RESEND_API_KEY` | from step 2 |
| `EMAIL_FROM` | `Karing4Life <hello@mail.karing4life.com>` |
| `EMAIL_REPLY_TO` | optional, defaults to `info@karing4life.com` |

Redeploy after adding them. Until they're set, nothing breaks: welcome emails simply wait and go out
on the member's next sign-in once email is configured.

### 5. Launch day
`src/lib/config.js` → `PRELAUNCH = false`, and Supabase → Authentication → *Allow new users to sign up* ON.
Remove the QA logins: `node scripts/qa-accounts.mjs --remove`.

## Changing email wording
Edit `api/_lib/emails.js`, then `node scripts/build-emails.mjs` and re-paste the changed
templates into Supabase. Welcome and reminder emails update on the next deploy.
