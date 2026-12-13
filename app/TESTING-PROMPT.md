# Karing4Life: full backend test (prompt for Claude in the browser)

Copy everything below the line into Claude (with the Claude in Chrome extension, in your own
Chrome so Cloudflare sees a normal browser). Fill in the two passwords where it says so, or
give them to Claude in the chat when it asks. Don't paste the Supabase, Resend or Cloudflare
**secret** keys anywhere; the test doesn't need them.

---

You are testing the live website **https://www.karing4life.com** for me (I'm the developer).
Karing4Life connects New York families with caregivers. I want to know whether the **backend**
works: sign-in, the five account types and their permissions, posts, private messaging, file
uploads, verification, notifications, security checks and emails. Payments are NOT built yet,
so skip anything about paying (buttons there say they open at launch; that's expected).

## Ground rules
- Work only on www.karing4life.com. Don't create accounts with anyone's real email, don't
  contact real members, and don't change anything on the **demo** or **sample** profiles except
  what a step below asks.
- **Cloudflare security check:** sign-in, forgot password and "send code" are protected by
  Cloudflare Turnstile. It's usually invisible. If a Cloudflare tick box appears at the bottom
  of the screen, **stop and ask me to tick it**. Don't try to solve it yourself.
- The site is in **pre-launch mode**: new sign-ups are closed on purpose. Clicking "Join" and
  submitting the form should open a "Launching soon" email popup instead of creating an
  account. That's a pass, not a bug.
- After each section, write down Pass / Fail / Couldn't test and a one-line note. For every
  Fail, include the page URL, what you did, what you expected and what happened (exact error
  text), plus a screenshot if you can.
- If something needs an email inbox (marked 📧), tell me exactly which email should have
  arrived and ask me to confirm it came, looks right and its button works.

## Test logins
| Role | Email | Password |
|---|---|---|
| Family | qa-family@qa.karing4life.com | *(I'll give you: K4L_QA_PASSWORD)* |
| Caregiver | qa-caregiver@qa.karing4life.com | same |
| Agency | qa-agency@qa.karing4life.com | same |
| Social worker (not yet onboarded) | qa-socialworker@qa.karing4life.com | same |
| Admin (also has all roles, portal switcher in the sidebar) | demo@karing4life.com | *(I'll give you: demo password)* |

Sign out between roles (sidebar → Sign out), or use a separate Chrome profile per role.

## 1. Public site and pre-launch
1. Open the home page, Families, Caregivers, Agencies, Membership, Pricing, FAQ, Kommunity,
   About, Contact. Each loads without errors, and the "Types of care" section lists 7 skilled
   and 7 non-skilled types, including **Hospice/Palliative Care**, with the Doula tile
   mentioning end-of-life support.
2. The "Launching soon" popup appears; closing it asks "Leave without getting notified?".
3. /join: pick each account type, fill the form, submit → "Launching soon" popup (no account).
   Password hint says "At least 8 characters, with letters and numbers"; a password without a
   number is rejected with that message.
4. /contact: send a short message marked as a test. It should succeed (admin will see it in §8).
5. /requests (public care requests): loads, filters by care type and region work.

## 2. Sign-in and account security
1. /signin with a wrong password → "Incorrect email or password." (no crash).
2. Sign in as **Family**. You land in the family portal.
3. "Keep me signed in" unticked → closing the browser and reopening signs you out; ticked →
   you stay signed in. (Optional if hard to test.)
4. Forgot password with a made-up address like `nobody-123@example.com` → "Check your inbox"
   message (it must not reveal whether the account exists).
5. Visit a portal you don't have, e.g. as Family open /portal/agency and /portal/admin → you're
   sent back to your own portal, never shown the other one.
6. Signed out, open /portal/family/settings → you're sent to /signin, and after signing in you
   land on that settings page.
7. **Settings → Password**: type a new password twice, click **Update password**. A
   **"Confirm it's you"** box must appear *after* you click (not before), saying a code was sent.
   Enter `00000000` → clear "code isn't right" error. "Send a new code" is disabled for 60 s.
   Click Cancel → the password is NOT changed. (QA inboxes can't receive mail, so don't finish
   this one; I'll test the code email with my own inbox.) 📧
8. **Settings → Email → Change**: enter a new address, Save → the same code box appears. Cancel.
9. **Settings → Email notifications**: toggle "New messages" off and on; the change saves
   (toast) and survives a page reload.

## 3. Family portal (qa-family)
1. Dashboard loads with no errors.
2. **Post a care request**: fill title, description, region, town, care types (include
   Hospice/Palliative Care), schedule, hours. Missing required fields show clear errors.
   Submit → it appears under My requests with "open for 14 days".
3. Try to post a **second** request right away → blocked with a message about one request per
   14 days.
4. Edit the request and save; the change shows.
5. **Find caregivers**: search by region and care type; open a caregiver profile. Verified
   caregivers show a badge. Saving/unsaving a caregiver works.
6. **Message a caregiver** from their profile. The contact counter goes down (10 per request).
   The message appears in Messages. Phone numbers/addresses are not shown anywhere publicly.
7. Leave the conversation open; note its URL for §4.

## 4. Caregiver portal (qa-caregiver)
1. Dashboard, My profile, Regions, Find work load.
2. **Profile**: edit headline, bio, care types (Hospice/Palliative Care is offered), schedule,
   languages; save; reload → changes kept. Upload a profile photo (a normal phone photo):
   upload succeeds quickly and the photo shows.
3. **Find work**: the Family request from §3 is visible if its region is one of yours;
   open it; reply to the family. The reply appears in Messages.
4. Back as **Family**, the reply is there, with an unread badge/notification that clears when
   you open the conversation.
5. 📧 New-message emails go out about 2 minutes after a message if it's still unread (at most one
   per conversation per hour). QA inboxes don't exist, so just note this for me to check.
6. **Verification**: upload a test image as an ID/license. It shows as "pending review".
7. A caregiver can't message a family that hasn't posted a request (no "Message" button, or a
   clear error).

## 5. Agency portal (qa-agency)
1. Company page: edit description, upload a logo; save and reload.
2. Job posts: create one, edit it, close/delete it.
3. Find caregivers: search works only in the agency's subscribed regions; messaging a
   caregiver works there, and is blocked with a clear message outside them.

## 6. Social worker portal (qa-socialworker)
1. On first sign-in, onboarding asks for an MSW degree or LCSW license before posting or
   contacting caregivers. Posting/contacting is blocked until a document is uploaded.
2. Upload a test document → posting a request becomes possible.
3. Same 14-day / 10-contact rules as families.

## 7. Notifications
1. The bell icon shows unread counts; opening Notifications lists items with working links.
2. "Mark all read" (or opening an item) clears the count.

## 8. Admin portal (demo@karing4life.com → Admin)
1. **Verification queue**: the caregiver document from §4 is waiting. Open the file (it opens
   in a new tab via a private, expiring link). **Reject** with a note like "Blurry photo, please
   re-upload", then upload again as the caregiver and **Approve** this time.
   - The caregiver sees the result in Notifications, and the verified badge appears on their
     profile after approval. 📧 Verification emails are sent right away (QA inbox: note for me).
2. **Users**: search for the QA accounts, open one, check details look right.
3. **Posts**: the Family request is listed; flagging/hiding works and hidden posts disappear
   from the caregiver feed.
4. **Inbox**: the contact-form message from §1 is there.
5. **Regions & care types (Catalog)**: Hospice/Palliative Care is listed and active. Don't
   change anything here.
6. **Logs**: your approve/reject actions are recorded.

## 9. Security spot-checks (read-only)
1. As Family, open a conversation URL that isn't yours (change the last part of a
   /messages/… URL to another conversation id you saw as Caregiver/Agency) → no messages shown.
2. As any non-admin, open /portal/admin → redirected away.
3. Open the browser dev tools → Network while reading Messages: message text comes from the
   server only for your own conversations. (Just confirm nothing obviously leaks.)
4. Verification files can't be opened without signing in (copy a file link, open it in a
   private window after it expires or signed out → access denied).

## 10. Emails I'll check with my own inbox 📧
List these back to me at the end so I can tick them off (sender: Karing4Life,
hello@ or noreply@mail.karing4life.com):
1. Confirm your email (sign-up) · 2. Welcome (per role) · 3. Confirmation code (password/email
change) · 4. Reset password · 5. Password changed · 6. Email changed · 7. New sign-in method
(Google) · 8. Change-email confirmation · 9. New message · 10. Verified / needs another look ·
11. Daily "new care requests" summary for caregivers (9:00 New York time) · 12. License
expiry reminder.

## 11. Clean up
Delete the test request, job post and conversations you created (or tell me which ones exist
so I can remove them), and restore any profile text you changed.

## Final report
Give me:
1. A table: section, test, Pass / Fail / Couldn't test, note.
2. Every failure in detail (URL, steps, expected, actual, screenshot).
3. Anything that felt slow, confusing or broken even if it technically passed.
4. The email checklist from §10.
