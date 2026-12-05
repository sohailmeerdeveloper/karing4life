// Every Karing4Life email's wording, in one place.
//  - AUTH_TEMPLATES: pasted into Supabase → Authentication → Emails. They contain Supabase's
//    {{ .ConfirmationURL }}-style placeholders, which Supabase fills in when it sends.
//    Rebuild the HTML files with:  node scripts/build-emails.mjs
//  - welcomeEmail(): sent by api/welcome.js through Resend after the address is confirmed.
import { BRAND, SITE, button, esc, h1, layout, linkFallback, p, panel, small, steps, textVersion } from './email-layout.js';

const hiGo = `Hi{{ if .Data.full_name }} {{ .Data.full_name }}{{ end }},`;
const notYou = 'If you didn’t ask for this, you can ignore this email. Nothing changes until the link is used.';
const securityNote = 'You’re getting this security notice because of a change to your Karing4Life account.';

export const AUTH_TEMPLATES = [
  {
    file: 'confirm-signup.html', dashboard: 'Confirm sign up',
    subject: 'Confirm your email to finish joining Karing4Life',
    html: () => layout({
      title: 'Confirm your email', preheader: 'One tap to confirm your address and open your Karing4Life portal.',
      body: h1('Welcome to Karing4Life') + p(hiGo)
        + p('Thanks for joining. Please confirm this is your email address so we can keep your account secure and send you updates about your care requests and messages.')
        + button('Confirm my email', '{{ .ConfirmationURL }}')
        + small('This link works once and expires in 24 hours.') + linkFallback('{{ .ConfirmationURL }}'),
      footnote: 'You’re receiving this because someone signed up at karing4life.com with this address. ' + notYou,
    }),
  },
  {
    file: 'magic-link.html', dashboard: 'Magic link',
    subject: 'Your Karing4Life sign-in link',
    html: () => layout({
      title: 'Sign in to Karing4Life', preheader: 'Tap to sign in. The link expires in 1 hour.',
      body: h1('Your sign-in link') + p('Hi,') + p('Tap the button below to sign in to your Karing4Life account. No password needed.')
        + button('Sign in to Karing4Life', '{{ .ConfirmationURL }}')
        + panel(`Or enter this code: <strong style="font-size:22px;letter-spacing:4px;color:${BRAND.ink}">{{ .Token }}</strong>`)
        + small('This link and code work once and expire in 1 hour.') + linkFallback('{{ .ConfirmationURL }}'),
      footnote: 'Someone asked to sign in with this email. ' + notYou,
    }),
  },
  {
    file: 'reset-password.html', dashboard: 'Reset password',
    subject: 'Reset your Karing4Life password',
    html: () => layout({
      title: 'Reset your password', preheader: 'Choose a new password for your Karing4Life account.',
      body: h1('Reset your password') + p('Hi,')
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
      body: h1('Confirm your new email') + p('Hi,')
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
      body: h1('You’re invited') + p('Hi,')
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
      body: h1('Confirm it’s you') + p('Hi,') + p('Enter this code to confirm the change you’re making to your account:')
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
      body: h1('Your password was changed') + p('Hi,')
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
      body: h1('Your email was changed') + p('Hi,')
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
      body: h1('New sign-in method added') + p('Hi,')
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
      ['Post a care request', 'Describe who needs care, when and where. It stays open for 14 days.'],
      ['Browse caregivers', 'Search by region, type of care and schedule. Verified caregivers show a badge.'],
      ['Message privately', 'Chat inside Karing4Life. Your phone and address stay private until you share them.'],
    ],
    cta: ['Post my first request', '/portal/family/requests/new'],
  },
  socialworker: {
    lead: 'Welcome aboard. Karing4Life helps you find trusted caregivers for the families you support.',
    steps: [
      ['Upload your degree or license', 'An MSW degree or LCSW license unlocks posting and contacting caregivers.'],
      ['Post a care request', 'Share what your client needs. Requests stay open for 14 days.'],
      ['Message caregivers', 'Reach out privately and coordinate care in one place.'],
    ],
    cta: ['Upload my credential', '/portal/socialworker/verification'],
  },
  caregiver: {
    lead: 'Welcome! Families across New York are looking for caregivers like you. Your first 14 days are free.',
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
      body: h1('Your account is ready') + p(hi) + p(esc(w.lead))
        + p('<strong style="color:' + BRAND.ink + '">Three quick steps to get started:</strong>', 'margin-bottom:10px')
        + steps(w.steps) + button(w.cta[0], url)
        + small('Questions? Just reply to this email or write to <a href="mailto:info@karing4life.com" style="color:' + BRAND.olive + '">info@karing4life.com</a>. A real person reads every message.'),
      footnote: 'You’re receiving this because you created a Karing4Life account. You can change which emails you get in Settings.',
    }),
    text: textVersion([hi.replace(/&#39;/g, "'"), w.lead, 'Get started:', ...w.steps.map(([t, d], i) => `${i + 1}. ${t}: ${d}`), `${w.cta[0]}: ${url}`,
      'Questions? Reply to this email or write to info@karing4life.com.']),
  };
}

// ---------- License renewal reminder (api/license-reminders.js) ----------
export function licenseReminderEmail(fullName, when, past) {
  const first = String(fullName || '').trim().split(/\s+/)[0] || 'there';
  const url = `${SITE}/portal/caregiver/verification`;
  const lead = past ? `Our records show your license expired in ${when}.` : `Our records show your license expires in ${when}.`;
  const how = 'Please renew it with the NY Office of the Professions, then upload the new copy and update the expiration date in your Karing4Life portal so your profile stays verified.';
  return {
    subject: past ? `Your license expired in ${when}: please renew it` : `Your license expires in ${when}: time to renew`,
    html: layout({
      title: 'License renewal reminder', preheader: lead,
      body: h1(past ? 'Your license has expired' : 'Time to renew your license') + p(`Hi ${esc(first)},`) + p(esc(lead)) + p(esc(how))
        + button('Update my license', url),
      footnote: 'You’re receiving this because your Karing4Life caregiver profile lists a license expiration date.',
    }),
    text: textVersion([`Hi ${first},`, `${lead} ${how}`, url]),
  };
}
