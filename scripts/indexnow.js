'use strict';
// Compare server-rendered public pages in two checkouts, then notify IndexNow after deployment.
const { setTimeout: delay } = require('node:timers/promises');
const path = require('node:path');
const { manifest, changedUrls, submit, deploymentReady } = require('../lib/indexnow');

async function main() {
  const [previousRoot, revision, mode] = process.argv.slice(2);
  if (!previousRoot || !/^[a-f0-9]{40}$/.test(revision || '') || !['--dry-run', '--submit'].includes(mode)) {
    throw new Error('Usage: node scripts/indexnow.js <previous-checkout> <deployed-commit-sha> <--dry-run|--submit>');
  }
  // Both checkouts render with the same year/environment and without optional analytics.
  delete process.env.CF_ANALYTICS_TOKEN;
  const urls = changedUrls(manifest(previousRoot), manifest(path.join(__dirname, '..')));
  console.log(JSON.stringify({ changedUrls: urls, mode }, null, 2));
  if (!urls.length || mode === '--dry-run') return;
  // Never announce unpublished content. Render supplies RENDER_GIT_COMMIT at runtime.
  for (let attempt = 0; attempt < 30; attempt++) {
    let ready = false;
    try { ready = await deploymentReady(revision); }
    catch (error) { console.log(`Deployment check: ${error.message}`); }
    if (ready) {
      console.log(JSON.stringify(await submit(urls)));
      return;
    }
    if (attempt < 29) await delay(20000);
  }
  throw new Error('Matching production revision/key did not become available; no URLs submitted. Re-run after deployment.');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
