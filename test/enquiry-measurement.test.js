'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.NODE_ENV = 'test';
process.env.CONTACT_RATE_LIMIT = '100';
process.env.ADMIN_KEY = 'test-measurement-admin';
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

const rows = new Map();
let emails = [], queries = [], dbFails = false, teamFails = false, receiptFails = false, otherSenders = 0;
const db = require('../lib/db');
db.query = async (sql, params = []) => {
  queries.push({ sql, params });
  if (dbFails) throw new Error('test database unavailable');
  if (sql.includes('COUNT(DISTINCT email)')) return { rows: [{ senders: otherSenders }] };
  if (sql.includes('ON CONFLICT (submission_id)')) {
    if (rows.has(params[7])) return { rows: [] };
    const row = { id: rows.size + 1, submissionId: params[7], channel: params[8], landingPath: params[9], status: 'pending' };
    rows.set(params[7], row);
    return { rows: [{ id: row.id }] };
  }
  if (sql.startsWith('UPDATE enquiries SET notification_status')) {
    [...rows.values()].find(row => row.id === params[1]).status = params[0];
  }
  if (sql.includes('COUNT(*)::int AS accepted')) {
    return { rows: [{ day: '2026-12-08', channel: 'google-search', landing_path: '/resources', topic: 'Occupational vision program', accepted: 1, notified: 1, notification_failed: 0, notification_pending: 0 }] };
  }
  return { rows: [] };
};
require('../lib/mailer').sendMail = async message => {
  if (message.idempotencyKey.startsWith('enquiry-team/') && teamFails) throw new Error('test notification failure');
  if (message.idempotencyKey.startsWith('enquiry-receipt/') && receiptFails) throw new Error('test receipt failure');
  emails.push(message);
};
const app = require('../server');
const { attribution, ensureSchema } = require('../lib/enquiry-measurement');
let server, base;
before(async () => {
  await new Promise(resolve => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); await db.end(); });
beforeEach(() => { rows.clear(); emails = []; queries = []; dbFails = teamFails = receiptFails = false; otherSenders = 0; });
const valid = () => ({ name: 'Example Person', email: 'person@example.com', topic: 'occupational-vision', message: 'An employer programme enquiry', formFillMs: 12000, submissionId: randomUUID(), acquisitionChannel: 'google-search', landingPath: '/resources' });
const post = body => fetch(base + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('attribution retains only an allowed channel, public canonical path and submission UUID', () => {
  const good = valid();
  assert.deepEqual(attribution(good), { channel: 'google-search', landingPath: '/resources', submissionId: good.submissionId });
  for (const landingPath of ['/contact?email=secret@example.com', 'https://example.com/private', '/portal', '/contact/thank-you', '/not-a-page']) {
    const clean = attribution({ acquisitionChannel: 'secret@example.com', landingPath, submissionId: ['not-an-id'] });
    assert.equal(clean.channel, 'unknown');
    assert.equal(clean.landingPath, null);
    assert.match(clean.submissionId, /^[a-f0-9-]{36}$/);
  }
});

test('accepted enquiry is stored once; sequential and concurrent retries do not notify twice', async () => {
  const body = valid();
  const result = await Promise.all([post(body), post(body)]);
  assert.ok(result.every(r => r.status === 200));
  assert.equal((await post(body)).status, 200);
  assert.equal(rows.size, 1);
  assert.equal(emails.length, 2);
  assert.equal(rows.get(body.submissionId).status, 'sent');
  assert.deepEqual(emails.map(e => e.idempotencyKey), [`enquiry-team/${body.submissionId}`, `enquiry-receipt/${body.submissionId}`]);
});

test('bots and invalid submissions never cross the measurement boundary', async () => {
  for (const patch of [{ website: 'spam' }, { formFillMs: 500 }]) assert.equal((await post({ ...valid(), ...patch })).status, 200);
  assert.equal((await post({ ...valid(), email: 'bad' })).status, 400);
  assert.equal(rows.size, 0);
  assert.equal(emails.length, 0);
  assert.equal(queries.length, 0);
});

const heldRows = () => queries.filter(q => /Suspected spam: not emailed/.test(String(q.params[6])));

test('RobertSnort is dropped however the name is written, whatever the address or fill time', async () => {
  for (const patch of [
    { name: 'RobertSnort', organization: 'RobertSnort' }, { name: 'Robert Snort' }, { name: 'robert-snort' },
    { name: 'Someone Else', organization: 'ROBERT SNORT' }, { name: 'RobertSnort', formFillMs: undefined },
  ]) {
    const res = await post({ ...valid(), email: `${randomUUID()}@example.com`, ...patch });
    assert.equal(res.status, 200, 'looks like success to the sender');
  }
  assert.equal(emails.length, 0);
  assert.equal(queries.length, 0);
});

test('likely spam is stored with a note but not emailed', async () => {
  const bots = [
    { name: 'ThomasGurne', organization: 'ThomasGurne', role: 'READ THE NEWS AND EARN $50,000,000 PER MONTH', formFillMs: undefined },
    { name: 'Telegram Darymarket', message: 'Message me on Telegram Darymarket', formFillMs: undefined },
    { name: 'JaneSpammer', organization: 'JaneSpammer', role: 'Hi i am wrote about your price for reseller', formFillMs: 12000 },
  ];
  for (const bot of bots) assert.equal((await post({ ...valid(), ...bot })).status, 200);
  assert.equal(emails.length, 0);
  assert.equal(heldRows().length, bots.length);
  assert.equal(rows.size, 0, 'held rows stay outside measured totals');
});

test('one name arriving from many addresses is held', async () => {
  otherSenders = 2;
  await post(valid());
  assert.equal(emails.length, 2, 'below the limit it is delivered');
  otherSenders = 3;
  await post(valid());
  assert.equal(emails.length, 2);
  assert.equal(heldRows().length, 1);
});

test('real enquiries with one spam-like detail are still delivered', async () => {
  const people = [
    { name: 'Robert Smith', organization: 'Snortheast Mining' },
    { name: 'Robert North', message: 'What is the price for 40 employees?' },
    { name: 'Dana Lee', role: 'Reseller', message: 'Please send your price list. Our budget is $50,000.' },
    { name: 'Dana Lee', message: 'Our site is https://example.com', formFillMs: undefined },
    { name: 'Dana Lee', message: 'You can contact me on WhatsApp', formFillMs: undefined },
    { name: 'McKay', organization: 'McKay', formFillMs: undefined },
  ];
  for (const person of people) {
    emails = [];
    assert.equal((await post({ ...valid(), ...person })).status, 200);
    assert.ok(emails.some(e => e.idempotencyKey.startsWith('enquiry-team/')), JSON.stringify(person));
  }
  assert.equal(heldRows().length, 0);
});

test('suspected spam that cannot be stored is emailed rather than lost', async () => {
  dbFails = true;
  await post({ ...valid(), name: 'Telegram Darymarket', message: 'Message me on Telegram Darymarket', formFillMs: undefined });
  assert.equal(emails.length, 1);
});

test('notification failure leaves a durable accepted enquiry marked failed, with no retry double-count', async () => {
  teamFails = true;
  const body = valid();
  assert.equal((await post(body)).status, 200);
  assert.equal(rows.get(body.submissionId).status, 'failed');
  assert.equal((await post(body)).status, 200);
  assert.equal(rows.size, 1);
  assert.equal(emails.length, 1, 'only the receipt succeeded');
});

test('receipt failure does not mark successful team notification failed or reject acceptance', async () => {
  receiptFails = true;
  const body = valid();
  assert.equal((await post(body)).status, 200);
  assert.equal(rows.get(body.submissionId).status, 'sent');
});

test('database outage preserves email fallback without inventing measured acceptance', async () => {
  dbFails = true;
  assert.equal((await post(valid())).status, 200);
  assert.equal(rows.size, 0);
  assert.equal(emails.length, 2);
  teamFails = true;
  assert.equal((await post(valid())).status, 500, 'cannot claim acceptance when storage and notification fail');
});

test('no-JavaScript forms receive distinct request IDs and retry safely without attribution', async () => {
  const first = await fetch(base + '/contact');
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const id = (await first.text()).match(/name="submissionId" value="([^"]+)"/)[1];
  const secondId = (await (await fetch(base + '/contact')).text()).match(/name="submissionId" value="([^"]+)"/)[1];
  assert.notEqual(id, secondId);
  const body = { ...valid(), submissionId: id, formFillMs: '', acquisitionChannel: '', landingPath: '' };
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(base + '/api/contact', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' }, body: new URLSearchParams(body) });
    assert.equal(response.status, 303);
  }
  assert.equal(rows.size, 1);
  assert.equal(rows.get(id).channel, 'unknown');
  assert.equal(rows.get(id).landingPath, null);
  assert.equal(emails.length, 1, 'no automatic receipt without a known human fill time');
});

test('aggregate report requires admin authorization and never selects enquiry contents', async () => {
  assert.equal((await fetch(base + '/api/admin/enquiry-metrics')).status, 403);
  const headers = { 'x-admin-key': process.env.ADMIN_KEY };
  assert.equal((await fetch(base + '/api/admin/enquiry-metrics?days=999', { headers })).status, 400);
  const response = await fetch(base + '/api/admin/enquiry-metrics?days=28', { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const report = await response.json();
  assert.equal(report.rows[0].accepted, 1);
  const sql = queries.at(-1).sql;
  assert.ok(!/SELECT\s+\*|\bname\b|\bemail\b|\bmessage\b|\bnotes\b/i.test(sql));
  assert.match(sql, /accepted_at AT TIME ZONE 'America\/Edmonton'/);
  assert.match(sql, /CASE WHEN subject = ANY/);
  dbFails = true;
  assert.equal((await fetch(base + '/api/admin/enquiry-metrics', { headers })).status, 503);
});

test('migration is additive, repeatable and gives submission IDs a database uniqueness boundary', async () => {
  await ensureSchema(); await ensureSchema();
  assert.equal(queries.length, 2);
  assert.match(queries[0].sql, /ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ/);
  assert.match(queries[0].sql, /CREATE UNIQUE INDEX IF NOT EXISTS enquiries_submission_id_unique/);
  assert.ok(!/DELETE|DROP|UPDATE enquiries/i.test(queries[0].sql));
});

const client = fs.readFileSync(path.join(__dirname, '../public/assets/js/enquiry-attribution.js'), 'utf8');
function visit(url, referrer, storage, options = {}) {
  const fields = { landingPath: { value: '' }, acquisitionChannel: { value: '' } };
  const context = {
    URL, URLSearchParams, Date,
    location: new URL(url),
    sessionStorage: { getItem: k => { if (options.blocked) throw Error('blocked'); return storage.get(k); }, setItem: (k, v) => storage.set(k, v) },
    document: { referrer, querySelector: selector => selector.includes('canonical') ? { href: url.split('?')[0].split('#')[0] } : selector.includes('robots') ? { content: options.noindex ? 'noindex' : 'index, follow' } : { elements: fields } },
  };
  vm.runInNewContext(client, context);
  return fields;
}

test('current-tab attribution survives internal navigation and never retains query values or referrer URLs', () => {
  const storage = new Map();
  visit('https://visionperformanceinc.ca/resources?email=private@example.com', 'https://www.google.ca/search?q=private', storage);
  const fields = visit('https://visionperformanceinc.ca/contact?topic=occupational-vision', 'https://visionperformanceinc.ca/resources', storage);
  assert.equal(fields.landingPath.value, '/resources');
  assert.equal(fields.acquisitionChannel.value, 'google-search');
  assert.ok(!JSON.stringify([...storage]).includes('private'));
  assert.ok(!JSON.stringify([...storage]).includes('google.ca'));
});

test('attribution expiry, new external arrivals, paid markers and blocked storage are handled', () => {
  const storage = new Map([['vpi.enquiry-attribution.v1', JSON.stringify({ landingPath: '/resources', channel: 'google-search', expiresAt: Date.now() - 1 })]]);
  assert.equal(visit('https://visionperformanceinc.ca/contact', '', storage).landingPath.value, '/contact');
  assert.equal(visit('https://visionperformanceinc.ca/contact?msclkid=secret', 'https://www.bing.com', storage).acquisitionChannel.value, 'paid');
  assert.equal(visit('https://visionperformanceinc.ca/contact', 'https://www.bing.com/search?q=secret', storage).acquisitionChannel.value, 'bing-search');
  assert.equal(visit('https://visionperformanceinc.ca/contact', 'https://example.org/private', storage, { blocked: true }).acquisitionChannel.value, 'referral');
  const empty = new Map();
  visit('https://visionperformanceinc.ca/contact/thank-you', '', empty, { noindex: true });
  assert.equal(empty.size, 0);
});

test('mailer passes per-submission idempotency keys to Resend without changing email content', async () => {
  let options;
  const module = { exports: {} };
  const code = fs.readFileSync(path.join(__dirname, '../lib/mailer.js'), 'utf8');
  vm.runInNewContext(code, { module, console, process: { env: { RESEND_API_KEY: 'test' } }, require: () => ({ Resend: class { constructor() { this.emails = { send: async (_payload, opts) => { options = opts; return { data: { id: 'test' } }; } }; } } }) });
  await module.exports.sendMail({ to: 'test@example.com', subject: 'test', text: 'test', idempotencyKey: 'enquiry-team/test' });
  assert.equal(options.idempotencyKey, 'enquiry-team/test');
});
