import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../api/delete-member.js';

Object.assign(process.env, { SUPABASE_URL: 'https://example.invalid', SUPABASE_SECRET_KEY: 'fixture', EMAIL_FROM: 'qa@example.invalid', RESEND_API_KEY: 'fixture' });
const uid = '11111111-1111-4111-8111-111111111111';
for (const scenario of ['member', 'denied', 'unconfirmed', 'accepted', 'failed']) {
  test('admin deletion: ' + scenario, async t => {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      const path = new URL(url).pathname.split('/').pop();
      calls.push(path);
      if (path === 'is_admin' || path === 'admin_delete_user') {
        assert.equal(new Headers(options.headers).get('authorization'), 'Bearer caller');
        if (path === 'is_admin') return Response.json(scenario !== 'member');
        return new Response(null, { status: scenario === 'denied' ? 403 : 204 });
      }
      if (path === uid) return Response.json({ id: uid, email: 'verified@example.invalid', email_confirmed_at: scenario !== 'unconfirmed' });
      assert.deepEqual(JSON.parse(options.body).to, ['verified@example.invalid']);
      assert.equal(options.headers['Idempotency-Key'], 'deletion-' + uid);
      return Response.json({}, { status: scenario === 'failed' ? 422 : 200 });
    });
    const response = await POST(new Request('https://example.invalid', { method: 'POST', headers: { Authorization: 'Bearer caller' }, body: JSON.stringify({ uid, email: 'ignored@example.invalid' }) }));
    assert.equal(response.status, { member: 403, denied: 409 }[scenario] || 200);
    const expected = ['is_admin'];
    if (scenario !== 'member') expected.push(uid, 'admin_delete_user');
    if (['accepted','failed'].includes(scenario)) expected.push('emails');
    assert.deepEqual(calls, expected);
    if (response.ok) assert.equal((await response.json()).receipt, scenario === 'unconfirmed' ? 'skipped' : scenario);
  });
}

test('deletion notice uses the branded alert layout and web support', async () => {
  const { deletionEmail } = await import('../api/_lib/emails.js');
  const { html, text } = deletionEmail();
  assert.match(html, /icon-192.png/);
  assert.match(html, /#b42330/);
  assert.match(html, /#fff5f5/);
  assert.doesNotMatch(html, /mailto:|undefined/);
  for (const body of [html, text]) {
    assert.match(body, /permanently deleted/);
    assert.ok(body.includes('https://karing4life.com/contact'));
  }
});
