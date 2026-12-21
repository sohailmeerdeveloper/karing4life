// Every Karing4Life email's wording, in one place.
//  - AUTH_TEMPLATES: pasted into Supabase → Authentication → Emails. They contain Supabase's
//    {{ .ConfirmationURL }}-style placeholders, which Supabase fills in when it sends.
//    Rebuild the HTML files with:  node scripts/build-emails.mjs
//  - welcomeEmail(): sent by api/welcome.js through Resend after the address is confirmed.
import { BRAND, SITE, button, cards, esc, eyebrow, h1, layout, linkFallback, p, panel, small, steps, textVersion } from './email-layout.js';

const hiGo = `Hi{{ if .Data.full_name }} {{ .Data.full_name }}{{ end }},`;
const notYou = 'If you didn’t ask for this, you can ignore this email. Nothing changes until the link is used.';
const securityNote = 'You’re getting this security notice because of a change to your Karing4Life account.';

export const AUTH_TEMPLATES = [
  {
    file: 'confirm-signup.html', dashboard: 'Confirm sign up',
    subject: 'Confirm your email to finish joining Karing4Life',
    html: () => layout({
      title: 'Confirm your email', preheader: 'One tap to confirm your address and open your Karing4Life portal.',
      body: eyebrow('One last step') + h1('Confirm your email and', 'you’re in.') + p(hiGo)
        + p('Thanks for joining. Please confirm this is your email address so we can keep your account secure and send you updates about your care requests and messages.')
        + button('Confirm my email', '{{ .ConfirmationURL }}')
        + small('This link works once and expires in 24 hours.') + linkFallback('{{ .ConfirmationURL }}'),
      footnote: 'You’re receiving this because someone signed up at karing4life.com with this address. ' + notYou,
    }),
  },
  {
    // Used by the portal's "Confirm it's you" step (password and email changes), not for signing in.
    file: 'magic-link.html', dashboard: 'Magic link',
    subject: 'Your Karing4Life confirmation code',
    html: () => layout({
      title: 'Your confirmation code', preheader: 'Your code: {{ .Token }}. Enter it to confirm it’s you.',
      body: eyebrow('Confirmation code') + h1('Confirm it’s', 'you.') + p('Hi,')
        + p('You’re making a change to your Karing4Life account. Enter this code on the page you were just on to confirm it’s you:')
        + panel(`<div style="text-align:center;font-size:34px;font-weight:700;letter-spacing:8px;color:${BRAND.ink}">{{ .Token }}</div>`)
        + small('The code works once and expires in 1 hour. We’ll never ask for it by phone or text.'),
      footnote: 'If you didn’t try to change anything, you can ignore this email: nothing changes without the code. If it keeps happening, change your password and contact info@karing4life.com.',
    }),
  },
  {
    file: 'reset-password.html', dashboard: 'Reset password',
    subject: 'Reset your Karing4Life password',
    html: () => layout({
      title: 'Reset your password', preheader: 'Choose a new password for your Karing4Life account.',
      body: eyebrow('Password reset') + h1('Choose a new', 'password.') + p('Hi,')
        + p('We got a request to reset the password for your Karing4Life account. Tap the button to choose a new one.')
        + button('Choose a new password', '{{ .ConfirmationURL }}')
        + small('This link works once and expires in 1 hour. Your current password keeps working until you set a new one.')
        + linkFallback('{{ .ConfirmationURL }}'),
      footnote: 'If you didn’t ask to reset your password, you can ignore this email. Your account is safe.',
    }),
  },
  {
    file: 'change-email.html', dashboard: 'Change email address',
    subject: 'Confirm your new email address',
    html: () => layout({
      title: 'Confirm your new email', preheader: 'Confirm the change to your Karing4Life sign-in email.',
      body: eyebrow('Account') + h1('Confirm your new', 'email.') + p('Hi,')
        + p('You asked to change the email on your Karing4Life account from <strong>{{ .Email }}</strong> to <strong>{{ .NewEmail }}</strong>. Tap the button to confirm.')
        + button('Confirm new email', '{{ .ConfirmationURL }}') + linkFallback('{{ .ConfirmationURL }}'),
      footnote: 'If you didn’t ask for this change, don’t tap the link and contact us at info@karing4life.com right away.',
    }),
  },
  {
    file: 'invite.html', dashboard: 'Invite user',
    subject: 'You’re invited to Karing4Life',
    html: () => layout({
      title: 'You’re invited', preheader: 'Accept your invitation and set up your Karing4Life account.',
      body: eyebrow('Invitation') + h1('You’re invited to', 'Karing4Life.') + p('Hi,')
        + p('You’ve been invited to join Karing4Life, New York’s home for finding trusted caregivers. Accept the invitation to set your password and finish your profile.')
        + button('Accept invitation', '{{ .ConfirmationURL }}') + linkFallback('{{ .ConfirmationURL }}'),
      footnote: 'If you weren’t expecting this invitation, you can ignore this email.',
    }),
  },
  {
    file: 'reauthentication.html', dashboard: 'Reauthentication',
    subject: 'Your Karing4Life verification code',
    html: () => layout({
      title: 'Verification code', preheader: 'Your code to confirm a sensitive change.',
      body: eyebrow('Verification code') + h1('Confirm it’s', 'you.') + p('Hi,') + p('Enter this code to confirm the change you’re making to your account:')
        + panel(`<div style="text-align:center;font-size:32px;font-weight:700;letter-spacing:8px;color:${BRAND.ink}">{{ .Token }}</div>`)
        + small('The code expires in 10 minutes.'),
      footnote: 'If you didn’t ask for a code, someone may know your password. Change it in Settings and contact info@karing4life.com.',
    }),
  },
  // Security notifications (Supabase → Authentication → Emails → Security). Turn each on there.
  {
    file: 'password-changed.html', dashboard: 'Security: Password changed',
    subject: 'Your Karing4Life password was changed',
    html: () => layout({
      title: 'Password changed', preheader: 'The password on your Karing4Life account was just changed.',
      body: eyebrow('Security notice') + h1('Your password was', 'changed.') + p('Hi,')
        + p('The password for your Karing4Life account <strong>{{ .Email }}</strong> was just changed.')
        + panel('<strong>Was this you?</strong> Then you’re all set, nothing else to do.<br><strong>Wasn’t you?</strong> Reset your password right away and let us know at <a href="mailto:info@karing4life.com" style="color:' + BRAND.olive + '">info@karing4life.com</a>.', BRAND.sand50)
        + button('Reset my password', `${SITE}/signin?forgot=1`, BRAND.olive),
      footnote: securityNote,
    }),
  },
  {
    file: 'email-changed.html', dashboard: 'Security: Email address changed',
    subject: 'Your Karing4Life email address was changed',
    html: () => layout({
      title: 'Email changed', preheader: 'The sign-in email on your Karing4Life account was changed.',
      body: eyebrow('Security notice') + h1('Your email was', 'changed.') + p('Hi,')
        + p('The sign-in email on your Karing4Life account was changed from <strong>{{ .OldEmail }}</strong> to <strong>{{ .Email }}</strong>.')
        + panel('If you didn’t make this change, contact us right away at <a href="mailto:info@karing4life.com" style="color:' + BRAND.olive + '">info@karing4life.com</a> so we can secure your account.', BRAND.sand50),
      footnote: securityNote,
    }),
  },
  {
    file: 'identity-linked.html', dashboard: 'Security: Identity linked',
    subject: 'A new sign-in method was added to your account',
    html: () => layout({
      title: 'Sign-in method added', preheader: 'You can now sign in to Karing4Life another way.',
      body: eyebrow('Security notice') + h1('New sign-in method', 'added.') + p('Hi,')
        + p('<strong>{{ .Provider }}</strong> sign-in was just connected to your Karing4Life account <strong>{{ .Email }}</strong>. You can now use it to sign in.')
        + panel('If you didn’t do this, change your password in Settings and contact <a href="mailto:info@karing4life.com" style="color:' + BRAND.olive + '">info@karing4life.com</a>.', BRAND.sand50),
      footnote: securityNote,
    }),
  },
];

// ---------- Welcome (sent once, after the email is confirmed) ----------
const WELCOME = {
  family: {
    lead: 'You’re in. Karing4Life helps you find a trusted caregiver for someone you love, right in your part of New York.',
    steps: [
      ['Post a care request', 'Describe who needs care, when and where. Your dashboard shows when the request expires.'],
      ['Browse caregivers', 'Search by region, type of care and schedule. Verified caregivers show a badge.'],
      ['Message privately', 'Chat inside Karing4Life. Your phone and address stay private until you share them.'],
    ],
    cta: ['Post my first request', '/portal/family/requests/new'],
  },
  socialworker: {
    lead: 'Welcome aboard. Karing4Life helps you find trusted caregivers for the families you support.',
    steps: [
      ['Upload your degree or license', 'An MSW degree or LCSW license unlocks posting and contacting caregivers.'],
      ['Post a care request', 'Share what your client needs. Check your dashboard for the expiration date.'],
      ['Message caregivers', 'Reach out privately and coordinate care in one place.'],
    ],
    cta: ['Upload my credential', '/portal/socialworker/verification'],
  },
  caregiver: {
    lead: 'Welcome! Families across New York are looking for caregivers like you. Check your portal for your trial end date.',
    steps: [
      ['Finish your profile', 'Add your experience, the care you offer and when you’re available.'],
      ['Get verified', 'Upload your ID (and license if you have one) to earn the verified badge families trust.'],
      ['Reply to care requests', 'See open requests in your regions and message families directly.'],
    ],
    cta: ['Complete my profile', '/portal/caregiver/onboarding'],
  },
  agency: {
    lead: 'Welcome to Karing4Life. Reach verified caregivers in the New York regions you serve.',
    steps: [
      ['Set up your company page', 'Add your logo, description and the regions you hire in.'],
      ['Post open jobs', 'Job posts reach caregivers in your subscribed regions.'],
      ['Contact caregivers', 'Search by region and care type and message candidates directly.'],
    ],
    cta: ['Set up my company', '/portal/agency/company'],
  },
};

export function welcomeEmail(role, fullName) {
  const w = WELCOME[role] || WELCOME.family;
  const first = String(fullName || '').trim().split(/\s+/)[0];
  const hi = first ? `Hi ${esc(first)},` : 'Hi there,';
  const url = SITE + w.cta[1];
  return {
    subject: first ? `Welcome to Karing4Life, ${first}!` : 'Welcome to Karing4Life!',
    html: layout({
      title: 'Welcome to Karing4Life', preheader: 'Your account is ready. Here’s how to get started.',
      body: eyebrow('Welcome') + h1('Your account is', 'ready.') + p(hi) + p(esc(w.lead))
        + p('<strong style="color:' + BRAND.ink + '">Three quick steps to get started:</strong>', 'margin-bottom:10px')
        + steps(w.steps) + button(w.cta[0], url)
        + small('Questions? Use the contact form on Karing4Life.'),
      footnote: 'You’re receiving this because you created a Karing4Life account. You can change which emails you get in Settings.',
    }),
    text: textVersion([hi.replace(/&#39;/g, "'"), w.lead, 'Get started:', ...w.steps.map(([t, d], i) => `${i + 1}. ${t}: ${d}`), `${w.cta[0]}: ${url}`,
      'Questions? Use the contact form on Karing4Life.']),
  };
}

// ---------- License renewal reminder (api/_lib/license.js) ----------
export function licenseReminderEmail(fullName, when, past) {
  const first = String(fullName || '').trim().split(/\s+/)[0] || 'there';
  const url = `${SITE}/portal/caregiver/verification`;
  const lead = past ? `Our records show your license expired in ${when}.` : `Our records show your license expires in ${when}.`;
  const how = 'Please renew it with the NY Office of the Professions, then upload the new copy and update the expiration date in your Karing4Life portal so your profile stays verified.';
  return {
    subject: past ? `Your license expired in ${when}: please renew it` : `Your license expires in ${when}: time to renew`,
    html: layout({
      title: 'License renewal reminder', preheader: lead,
      body: eyebrow('License reminder') + (past ? h1('Your license has', 'expired.') : h1('Time to renew your', 'license.')) + p(`Hi ${esc(first)},`) + p(esc(lead)) + p(esc(how))
        + button('Update my license', url),
      footnote: 'You’re receiving this because your Karing4Life caregiver profile lists a license expiration date.',
    }),
    text: textVersion([`Hi ${first},`, `${lead} ${how}`, url]),
  };
}

// ---------- Notifications (api/notify-emails.js and api/daily-emails.js) ----------
const firstName = (n) => String(n || '').trim().split(/\s+/)[0];
const hiName = (n) => (firstName(n) ? `Hi ${esc(firstName(n))},` : 'Hi there,');
const prefsNote = 'You can turn these emails off any time in your portal under Settings → Email notifications.';

/** Someone sent a message. The text itself is never emailed, only who it's from. */
export function messageEmail(fullName, from, link, createdAt) {
  const url = SITE + link;
  // Give repeated reminders distinct, stable subjects and visible context in Gmail.
  const sent = new Date(createdAt);
  const when = Number.isFinite(sent.getTime()) ? sent.toLocaleString('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }) : '';
  return {
    subject: `New message from ${from} on Karing4Life${when ? ' · ' + when : ''}`,
    html: layout({
      title: 'New message', preheader: `${from} sent you a message. Open Karing4Life to read and reply.`,
      body: eyebrow('New message') + h1('You have a new', 'message.') + p(hiName(fullName))
        + p(`<strong style="color:${BRAND.ink}">${esc(from)}</strong> sent you a message on Karing4Life.`)
        + (when ? small('Sent ' + when) : '')
        + panel('For your privacy, messages stay inside Karing4Life. Open the conversation to read it and reply.')
        + button('Read and reply', url) + linkFallback(url),
      footnote: 'You’re receiving this because you have an unread message. ' + prefsNote,
    }),
    text: textVersion([hiName(fullName), `${from} sent you a message on Karing4Life.`, ...(when ? ['Sent ' + when] : []), 'Read and reply: ' + url]),
  };
}

/** Admin reviewed the member's documents. */
export function verificationEmail(fullName, approved, note, link) {
  const url = SITE + link;
  const body = approved
    ? eyebrow('Verified', BRAND.olive) + h1('You’re', 'verified.') + p(hiName(fullName))
      + p('Good news: our team reviewed your documents and your account is now verified.')
      + panel('Your <strong style="color:' + BRAND.ink + '">verified badge</strong> now shows on your profile, so families and caregivers know you’ve been checked.')
      + button('Go to my portal', SITE + '/portal')
    : eyebrow('Verification') + h1('We need another', 'look.') + p(hiName(fullName))
      + p('Our team reviewed your documents but couldn’t verify your account yet.')
      + panel(`<strong style="color:${BRAND.ink}">What to fix:</strong><br>${esc(note || 'Please upload a clearer copy of your document.')}`, BRAND.sand50)
      + p('Upload a new copy and we’ll take another look, usually within one business day.')
      + button('Upload a new document', url);
  return {
    subject: approved ? 'You’re verified on Karing4Life' : 'Your Karing4Life verification needs another look',
    html: layout({
      title: approved ? 'You’re verified' : 'Verification update',
      preheader: approved ? 'Your verified badge is now showing on your profile.' : 'Please upload a new document so we can verify your account.',
      body, footnote: 'You’re receiving this because you submitted documents for verification on Karing4Life.',
    }),
    text: textVersion([hiName(fullName), approved ? 'Your account is now verified. Your badge shows on your profile.' : `We couldn't verify your account yet. ${note || 'Please upload a clearer copy of your document.'} Upload a new one: ${url}`]),
  };
}

/** Once a day: new care requests and jobs in the caregiver's regions. items: [{ title, where, link }] */
export function postsDigestEmail(fullName, items) {
  const shown = items.slice(0, 5), more = items.length - shown.length;
  const n = items.length;
  const url = SITE + '/portal/caregiver/posts';
  return {
    subject: n === 1 ? `New care request in ${items[0].where}` : `${n} new care requests in your regions`,
    html: layout({
      title: 'New care requests', preheader: shown.map((i) => i.title).join(' · '),
      body: eyebrow('Today in your regions') + h1(n === 1 ? 'A family needs' : `${n} families need`, 'care.') + p(hiName(fullName))
        + p(n === 1 ? 'A new request was posted where you work. Families hear first from the caregivers who reply early.' : 'New requests were posted where you work. Families hear first from the caregivers who reply early.')
        + cards(shown.map((i) => ({ title: esc(i.title), meta: esc(i.where), href: SITE + i.link })))
        + (more > 0 ? small(`And ${more} more in your portal.`) : '')
        + button('See all requests', url),
      footnote: 'You’re receiving this daily summary because you offer care in these regions. ' + prefsNote,
    }),
    text: textVersion([hiName(fullName), 'New care requests in your regions:', ...shown.map((i) => `- ${i.title} (${i.where}): ${SITE + i.link}`), more > 0 ? `And ${more} more: ${url}` : url]),
  };
}

export function deletionEmail() {
  const subject = 'Your Karing4Life account has been deleted';
  const url = SITE + '/contact';
  const red = '#b42330';
  const available = new Date(Date.now() + 168 * 3600000 + 60000).toLocaleString('en-US', {
    timeZone: 'America/New_York', dateStyle: 'long', timeStyle: 'short',
  });
  const detail = 'Your account has been permanently deleted. You can no longer sign in or access your profile and messages. After the seven-day waiting period, you can register again with this email on ' + available + ' (New York time).';
  const help = 'If you did not expect this change, please contact our team through the website. Never share your password or a sign-in code.';
  return {
    subject,
    html: layout({
      title: subject, preheader: 'Your account was removed. Contact us if this was unexpected.', alert: true,
      body: eyebrow('Account alert', red)
        + h1('Your account has been', '<span style="color:' + red + '">deleted.</span>')
        + p(detail)
        + panel('<strong style="color:' + red + '">Didn’t expect this?</strong><br>' + help, '#fff1f2')
        + button('Contact Karing4Life', url, red) + linkFallback(url),
      footnote: 'This is a one-time confirmation of account deletion.',
    }),
    text: textVersion([detail, help, url]),
  };
}
