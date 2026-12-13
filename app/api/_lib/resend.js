// Sends one email through Resend (https://resend.com). Needs RESEND_API_KEY and EMAIL_FROM
// (or the older REMINDER_FROM), e.g. "Karing4Life <hello@mail.karing4life.com>", on a domain
// verified in Resend. EMAIL_REPLY_TO is optional (defaults to info@karing4life.com).
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && (process.env.EMAIL_FROM || process.env.REMINDER_FROM));

export async function sendEmail(to, { subject, html, text }, { idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;   // Resend drops exact repeats for 24 h
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers,
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || process.env.REMINDER_FROM,
      reply_to: process.env.EMAIL_REPLY_TO || 'info@karing4life.com',
      to: [to], subject, html, text,
    }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
