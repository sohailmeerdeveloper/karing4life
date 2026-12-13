# Supabase auth email templates

Supabase → Authentication → Emails. For each template: paste the subject, then replace the
whole message body with the contents of the file (switch the editor to "Source" / HTML).
Regenerate after wording changes: `node scripts/build-emails.mjs`.

| Template in Supabase | Subject | File |
|---|---|---|
| Confirm sign up | Confirm your email to finish joining Karing4Life | `confirm-signup.html` |
| Magic link | Your Karing4Life confirmation code | `magic-link.html` |
| Reset password | Reset your Karing4Life password | `reset-password.html` |
| Change email address | Confirm your new email address | `change-email.html` |
| Invite user | You’re invited to Karing4Life | `invite.html` |
| Reauthentication | Your Karing4Life verification code | `reauthentication.html` |
| Security: Password changed | Your Karing4Life password was changed | `password-changed.html` |
| Security: Email address changed | Your Karing4Life email address was changed | `email-changed.html` |
| Security: Identity linked | A new sign-in method was added to your account | `identity-linked.html` |

The welcome, new message, verification, daily new-requests and license emails are sent by our
own code through Resend (api/welcome.js, api/notify-emails.js, api/daily-emails.js) and don't
need pasting anywhere.
