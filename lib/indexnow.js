'use strict';
const path = require('node:path');
const { createHash } = require('node:crypto');

const ORIGIN = 'https://visionperformanceinc.ca';
// IndexNow's ownership key is intentionally hosted as a public text file.
const KEY = 'b51c426bb8274e8da95409a17e29c016';
const KEY_LOCATION = `${ORIGIN}/${KEY}.txt`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';

function manifest(root) {
  const { pages } = require(path.resolve(root, 'lib/pages.js')).load();
  return Object.fromEntries([...pages.values()]
    .filter(p => p.meta.sitemap !== false && !/noindex/i.test(p.meta.robots || ''))
    .map(p => [ORIGIN + p.meta.path, createHash('sha256').update(p.html).digest('hex')]));
}

function changedUrls(previous, current) {
  return [...new Set([...Object.keys(previous), ...Object.keys(current)])]
    .filter(url => previous[url] !== current[url]).sort();
}

function payload(urls) {
  if (!urls.length || urls.length > 10000) throw new Error('Submit between 1 and 10,000 URLs');
  for (const value of urls) {
    const url = new URL(value);
    if (url.origin !== ORIGIN || url.username || url.password || url.search || url.hash ||
        /^\/(api|portal|staff|admin)(\/|$)/i.test(url.pathname)) {
      throw new Error(`Not a public canonical VPI URL: ${value}`);
    }
  }
  return { host: new URL(ORIGIN).hostname, key: KEY, keyLocation: KEY_LOCATION, urlList: urls };
}

async function submit(urls, fetcher = fetch) {
  const response = await fetcher(ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload(urls)), signal: AbortSignal.timeout(30000), redirect: 'error',
  });
  if (![200, 202].includes(response.status)) throw new Error(`IndexNow rejected submission: HTTP ${response.status}`);
  return { status: response.status, count: urls.length, validationPending: response.status === 202 };
}

async function deploymentReady(revision, fetcher = fetch) {
  if (!/^[a-f0-9]{40}$/.test(revision || '')) throw new Error('Expected a full Git commit SHA');
  const health = await fetcher(`${ORIGIN}/health`, { cache: 'no-store', signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!health.ok || (await health.json()).revision !== revision) return false;
  const key = await fetcher(KEY_LOCATION, { cache: 'no-store', signal: AbortSignal.timeout(15000), redirect: 'error' });
  return key.ok && (await key.text()).trim() === KEY;
}

module.exports = { ORIGIN, KEY, KEY_LOCATION, manifest, changedUrls, payload, submit, deploymentReady };
