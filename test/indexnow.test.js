'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ORIGIN, KEY, manifest, changedUrls, payload, submit, deploymentReady } = require('../lib/indexnow');

test('rendered manifest excludes private/error pages and identical releases submit nothing', () => {
  const pages = manifest(path.join(__dirname, '..'));
  assert.ok(pages[ORIGIN + '/resources/occupational-vision-program-guide']);
  assert.ok(!Object.keys(pages).some(url => /\/(404|500|portal|staff|admin)(\/|$)/.test(new URL(url).pathname)));
  assert.deepEqual(changedUrls(pages, pages), []);
  assert.equal(fs.readFileSync(path.join(__dirname, '../public', `${KEY}.txt`), 'utf8').trim(), KEY);
});

test('comparison includes additions, updates, removals, and URLs made non-indexable', () => {
  assert.deepEqual(changedUrls({ '/same': 'a', '/edit': 'a', '/gone': 'x' }, { '/same': 'a', '/edit': 'b', '/new': 'n' }), ['/edit', '/gone', '/new']);
});

test('payload rejects foreign hosts, private routes, query strings and empty batches', () => {
  for (const urls of [[], ['https://example.com/'], [ORIGIN + '/api/contact'], [ORIGIN + '/portal'], [ORIGIN + '/?token=x'], [ORIGIN + '/#main']]) {
    assert.throws(() => payload(urls));
  }
  assert.equal(payload([ORIGIN + '/resources']).host, 'visionperformanceinc.ca');
});

test('deployment gate requires matching production revision and hosted ownership key', async () => {
  const revision = 'a'.repeat(40);
  const fake = (sha, key) => async url => url.endsWith('/health')
    ? new Response(JSON.stringify({ status: 'ok', revision: sha })) : new Response(key);
  assert.equal(await deploymentReady(revision, fake('b'.repeat(40), KEY)), false);
  assert.equal(await deploymentReady(revision, fake(revision, 'wrong-key')), false);
  assert.equal(await deploymentReady(revision, fake(revision, KEY)), true);
});

test('submission distinguishes key validation pending and rejects API errors', async () => {
  for (const status of [200, 202]) {
    const result = await submit([ORIGIN + '/resources'], async (url, options) => {
      assert.equal(url, 'https://api.indexnow.org/indexnow');
      assert.deepEqual(JSON.parse(options.body).urlList, [ORIGIN + '/resources']);
      return new Response('', { status });
    });
    assert.equal(result.validationPending, status === 202);
  }
  for (const status of [400, 403, 422, 429, 500]) {
    await assert.rejects(submit([ORIGIN + '/resources'], async () => new Response('', { status })), /rejected/);
  }
});
