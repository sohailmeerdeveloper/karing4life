import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { runInstantEmails } from '../api/_lib/notify.js';

process.env.EMAIL_FROM = 'test@example.invalid';
process.env.RESEND_API_KEY = 'test-only';

const testAddresses = new Map([
  ['sample agency', 'Agency3@Sample.Karing4Life.com'],
  ['QA agency', 'qa-agency@qa.karing4life.com'],
  ['demo', 'demo@karing4life.com'],
]);

for (const scenario of [...testAddresses.keys(), 'new', 'multiple unread', 'read', 'opt-out', 'suspended', 'just arrived', 'already replied', 'read during claim', 'rejected', 'transient']) {
  test('message notification: ' + scenario, async (t) => {
    const now = Date.now();
    const row = {
      id: 'id', user_id: 'e7c0400c-6233-4cc4-8b40-26e6c6a83d80', kind: 'message', title: 'New message from Test',
      link: '/portal/family/messages/conversation', body: 'PRIVATE TEXT',
      created_at: new Date(now - (scenario === 'just arrived' ? 1000 : 200000)).toISOString(),
      read_at: scenario === 'read' ? new Date().toISOString() : null,
      profiles: { status: scenario === 'suspended' ? 'suspended' : 'active', settings: { email_messages: scenario !== 'opt-out' } },
    };
    const rows = scenario === 'multiple unread' ? [row, { ...row, id: 'second' }] : [row];
    const patches = [], sent = [], deliveryKeys = [];
    const mock = async (input, options) => {
      const { pathname, searchParams } = new URL(input);
      if (pathname === '/rest/v1/notifications' && options.method === 'GET') return Response.json(rows);
      if (options.method === 'HEAD') {
        assert.equal(pathname, '/rest/v1/messages');
        assert.equal(searchParams.get('created_at'), 'gt.' + row.created_at);
        const count = scenario === 'already replied' ? 1 : 0;
        return new Response(null, { headers: { 'content-range': '*/' + count } });
      }
      if (options.method === 'PATCH') {
        patches.push(JSON.parse(options.body));
        if (scenario === 'read during claim' && searchParams.get('read_at') === 'is.null') return Response.json([]);
        return Response.json(rows.filter(({ id }) => searchParams.get('id') === `in.(${id})`));
      }
      if (pathname === '/auth/v1/admin/users/' + row.user_id) return Response.json({ id: row.user_id, email: testAddresses.get(scenario) || 'member@example.invalid' });
      if (pathname === '/emails') {
        sent.push(JSON.parse(options.body));
        deliveryKeys.push(new Headers(options.headers).get('idempotency-key'));
        return Response.json({}, { status: scenario === 'rejected' ? 422 : scenario === 'transient' ? 503 : 200 });
      }
      throw new Error('Unexpected request ' + pathname);
    };
    t.mock.method(globalThis, 'fetch', mock);
    t.mock.method(console, 'error', () => {});
    const db = createClient('https://db.example.invalid', 'test-only', { global: { fetch: mock }, auth: { persistSession: false } });
    const result = await runInstantEmails(db, now);
    assert.equal(result.sent, scenario === 'multiple unread' ? 2 : Number(scenario === 'new'));
    assert.equal(result.failed, Number(['rejected','transient'].includes(scenario)));
    assert.equal(sent.length, result.sent + result.failed);
    assert.equal(JSON.stringify(sent).includes('PRIVATE TEXT'), false);
    assert.equal(patches.some((p) => p.emailed_at === null), scenario === 'transient');
    if (testAddresses.has(scenario)) assert.equal(result.skipped, 1);
    if (result.skipped) assert.ok(patches[0].email_skipped);
    if (scenario === 'just arrived') assert.equal(patches.length, 0);
    if (scenario === 'new') assert.deepEqual(sent[0].to, ['member@example.invalid']);
    if (scenario === 'multiple unread') {
      assert.deepEqual(deliveryKeys, ['notif-id', 'notif-second']);
      for (const email of sent) {
        const url = `https://karing4life.com${row.link}`;
        assert.ok(email.html.includes(`href="${url}"`));
        assert.ok(email.text.includes(url));
      }
    }
  });
}

test('repeat reminders include the original New York message time', async () => {
  const { messageEmail } = await import('../api/_lib/emails.js');
  const reminder = time => messageEmail('QA', 'Test', '/portal/family/messages/test', time);
  const first = reminder('2026-12-19T18:24:00Z');
  assert.notEqual(first.subject, reminder('2026-12-19T18:28:00Z').subject);
  for (const part of [first.subject, first.html, first.text]) assert.match(part, /1:24 PM EST/);
  assert.equal(first.subject, reminder('2026-12-19T18:24:00Z').subject);
});
