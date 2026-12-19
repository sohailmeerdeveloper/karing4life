// One look for every Karing4Life email: the Supabase auth emails (built into
// supabase/email-templates/ by scripts/build-emails.mjs) and the ones we send through
// Resend (welcome, license reminders). Table layout + inline styles so it renders the same
// in Gmail, Outlook, Apple Mail and phone apps. Files in api/_lib are not deployed as functions.

export const SITE = 'https://karing4life.com';
const ASSETS = 'https://www.karing4life.com';   // the site's canonical host (no redirect for images)
export const BRAND = {
  ink: '#283618', text: '#3A4A26', muted: '#5A6347', olive: '#606C38', olive50: '#F6F5E4',
  olive100: '#ECEDD5', cream: '#FEFAE0', paper: '#FFFEF7', sand: '#DDA15E', sand50: '#FBF1DF',
  orange: '#FB6F07', rust: '#BC6C25',
};
// Same fonts as the website. Apple Mail, iOS and Outlook for Mac load them; Gmail and
// Outlook for Windows can't load web fonts and use the next one in the list (Segoe UI on
// Windows, Helvetica Neue on Mac), so headings use weight 700, which looks right in all of them.
const FONT = "'Plus Jakarta Sans','Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif";
const SERIF = "'Instrument Serif',Georgia,'Times New Roman',serif";

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Big rounded call-to-action button (works in Outlook too). `href` is inserted as-is. */
export function button(label, href, color = BRAND.orange) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px"><tr><td align="center" bgcolor="${color}" style="border-radius:999px;background:${color}">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${href}" style="height:50px;v-text-anchor:middle;width:280px" arcsize="50%" stroke="f" fillcolor="${color}"><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold">${label}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><a href="${href}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:${FONT};font-size:16px;font-weight:700;line-height:20px;color:#ffffff;text-decoration:none;border-radius:999px;background:${color}">${label}</a><!--<![endif]-->
</td></tr></table>`;
}

export const p = (html, extra = '') => `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:${BRAND.text};${extra}">${html}</p>`;
export const small = (html) => `<p style="margin:0 0 12px;font-family:${FONT};font-size:13px;line-height:1.55;color:${BRAND.muted}">${html}</p>`;
/** Headline in the website's style: bold green sans, with an optional italic serif accent. */
export const h1 = (html, accent = '') => `<h1 style="margin:0 0 18px;font-family:${FONT};font-size:30px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:${BRAND.ink}">${html}${accent ? ` <span style="font-family:${SERIF};font-weight:normal;font-style:italic;letter-spacing:0;font-size:34px">${accent}</span>` : ''}</h1>`;

/** Small label above the headline, like the site's "• LAUNCHING SOON". */
export const eyebrow = (text, color = BRAND.rust) =>
  `<p style="margin:0 0 12px;font-family:${FONT};font-size:12px;line-height:1;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${color}"><span style="color:${BRAND.orange};font-size:15px;vertical-align:-1px">&#9679;</span>&nbsp; ${text}</p>`;

/** A list of linked cards, e.g. new care requests. items: [{ title, meta, href }] */
export function cards(items) {
  const rows = items.map((it) => `<tr><td style="padding:0 0 10px"><a href="${it.href}" target="_blank" style="display:block;text-decoration:none;background:${BRAND.paper};border:1px solid ${BRAND.olive100};border-radius:14px;padding:14px 16px">
<span style="display:block;font-family:${FONT};font-size:15px;font-weight:700;line-height:1.4;color:${BRAND.ink}">${it.title}</span>
<span style="display:block;font-family:${FONT};font-size:13px;line-height:1.5;color:${BRAND.muted};margin-top:3px">${it.meta} &nbsp;<span style="color:${BRAND.orange};font-weight:700">View &rarr;</span></span></a></td></tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 6px">${rows}</table>`;
}

/** Fallback link shown under a button, for mail apps that block buttons. */
export const linkFallback = (href) =>
  small(`Button not working? Copy this link into your browser:<br><a href="${href}" style="color:${BRAND.olive};word-break:break-all">${href}</a>`);

/** A soft highlighted box, e.g. for a one-time code or a list of next steps. */
export const panel = (html, bg = BRAND.olive50) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px"><tr><td style="background:${bg};border-radius:16px;padding:20px 22px;font-family:${FONT};font-size:15px;line-height:1.6;color:${BRAND.text}">${html}</td></tr></table>`;

/** Numbered steps inside a panel. items: [ [title, text], ... ] */
export function steps(items) {
  const rows = items.map(([t, d], i) => `<tr>
<td valign="top" style="padding:0 14px 14px 0;width:30px"><div style="width:28px;height:28px;border-radius:999px;background:${BRAND.olive};color:#fff;font-family:${FONT};font-size:14px;font-weight:700;line-height:28px;text-align:center">${i + 1}</div></td>
<td valign="top" style="padding:3px 0 14px;font-family:${FONT};font-size:15px;line-height:1.5;color:${BRAND.text}"><strong style="color:${BRAND.ink}">${t}</strong><br>${d}</td></tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 10px;background:${BRAND.olive50};border-radius:16px"><tr><td style="padding:20px 20px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table></td></tr></table>`;
}

/**
 * Full email document.
 *  title     <title> and accessible name
 *  preheader the grey preview line inbox apps show next to the subject
 *  body      inner HTML (use h1/p/button/... above)
 *  footnote  why they got this email (security emails say "if this wasn't you…")
 */
export function layout({ title, preheader = '', body, footnote = '', alert = false }) {
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@1&family=Plus+Jakarta+Sans:wght@400;700;800&display=swap" rel="stylesheet">
<!--[if mso]><xml><o:OfficeDocumentSettings xmlns:o="urn:schemas-microsoft-com:office:office"><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
  @media (max-width:600px){ .k4l-card{padding:28px 22px !important} .k4l-outer{padding:12px !important} }
  a{color:${BRAND.olive}}
</style>
</head>
<body style="margin:0;padding:0;background:${alert ? '#fff5f5' : BRAND.cream};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${esc(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${alert ? '#fff5f5' : BRAND.cream}" style="background:${alert ? '#fff5f5' : BRAND.cream}">
<tr><td align="center" class="k4l-outer" style="padding:28px 16px 20px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px">
    <tr><td align="center" style="padding:0 0 18px">
      <a href="${SITE}" target="_blank" style="text-decoration:none"><img src="${ASSETS}/icon-192.png" width="84" height="84" alt="Karing4Life" style="display:block;border:0;border-radius:22px;width:84px;height:84px"></a>
    </td></tr>
    <tr><td class="k4l-card" bgcolor="#ffffff" style="background:#ffffff;border-radius:24px;padding:36px 40px 28px;border:1px solid ${alert ? '#fecaca' : BRAND.olive100};box-shadow:0 10px 30px rgba(40,54,24,.06)">
      ${body}
      <p style="margin:26px 0 0;font-family:${FONT};font-size:16px;line-height:1.6;color:${BRAND.text}">With care,<br><strong style="color:${BRAND.ink}">The Karing4Life team</strong></p>
    </td></tr>
    <tr><td align="center" style="padding:18px 18px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${BRAND.muted}">
      ${footnote ? `<p style="margin:0 0 10px">${footnote}</p>` : ''}
      <p style="margin:0 0 6px"><a href="${SITE}" style="color:${BRAND.olive};text-decoration:none;font-weight:bold">karing4life.com</a> &nbsp;·&nbsp; <a href="${SITE}/contact" style="color:${BRAND.olive};text-decoration:none">Contact us</a></p>
      <p style="margin:0">Connecting New York families with trusted caregivers.</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

/** Plain-text version (better deliverability; shown by text-only mail apps). */
export const textVersion = (lines) => `${lines.join('\n\n')}\n\nWith care,\nThe Karing4Life team\n${SITE}`;
