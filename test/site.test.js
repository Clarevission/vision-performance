'use strict';
// Regression suite for the corporate site. Run with `npm test` (node:test, no dependencies).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

process.env.NODE_ENV = 'test';
process.env.CONTACT_RATE_LIMIT = '100';
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;
delete process.env.NOTIFY_EMAIL;

const app = require('../server');
const { load, SITE_URL } = require('../lib/pages');
const { pages } = load();

let base;
let server;
const silence = console.log;
before(async () => {
  console.log = () => {}; // mailer dev fallback logs every email
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  console.log = silence;
  // Close keep-alive sockets and the (unconnected) DB pool so the process exits immediately.
  server.closeAllConnections();
  server.close();
  await require('../lib/db').end().catch(() => {});
});

const get = (p, opts = {}) => fetch(base + p, { redirect: 'manual', ...opts });
const textOf = html => html
  .replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const attr = (html, re) => [...html.matchAll(re)].map(m => m[1]);

test('IndexNow ownership file and deployment gate are available without exposing environment values', async () => {
  const { KEY } = require('../lib/indexnow');
  const key = await get(`/${KEY}.txt`);
  assert.equal(key.status, 200);
  assert.equal((await key.text()).trim(), KEY);
  const previous = process.env.RENDER_GIT_COMMIT;
  try {
    process.env.RENDER_GIT_COMMIT = 'a'.repeat(40);
    const health = await get('/health');
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await health.json(), { status: 'ok', revision: 'a'.repeat(40) });
    process.env.RENDER_GIT_COMMIT = 'invalid-value';
    assert.deepEqual(await (await get('/health')).json(), { status: 'ok' });
  } finally {
    if (previous === undefined) delete process.env.RENDER_GIT_COMMIT;
    else process.env.RENDER_GIT_COMMIT = previous;
  }
});

test('employer planning downloads are usable and do not imply live delivery', async () => {
  const hub = pages.get('/solutions/program-planning');
  assert.ok(hub, 'planning centre exists');
  const kits = attr(hub.html, /href="(\/assets\/downloads\/[^"\s]+\.pdf)" download/g);
  assert.equal(kits.length, 4);
  assert.ok(!/href="[^"]+\.md"|Markdown/i.test(hub.html));
  for (const kit of kits) {
    const response = await get(kit);
    assert.equal(response.status, 200, kit);
    assert.match(response.headers.get('content-type'), /application\/pdf/);
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(body.subarray(0, 5).toString(), '%PDF-', 'download is a real PDF');
  }
  const sitemap = await (await get('/sitemap.xml')).text();
  assert.ok(sitemap.includes(SITE_URL + '/solutions/program-planning'));
  assert.ok(!sitemap.includes('/assets/downloads/'));
});

test('search answers are visible and identical to structured answers', () => {
  const answers = require('../lib/search-answers');
  for (const [url, entries] of Object.entries(answers)) {
    const html = pages.get(url).html;
    const blocks = attr(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g).map(JSON.parse);
    const faq = blocks.filter(b => b['@type'] === 'FAQPage');
    assert.equal(faq.length, 1, url);
    assert.equal(faq[0].mainEntity.length, entries.length);
    for (const [i, [question, answer]] of entries.entries()) {
      assert.ok(html.includes(`<h3>${require('../lib/pages').esc(question)}</h3>`));
      assert.ok(html.includes(`<p>${require('../lib/pages').esc(answer)}</p>`));
      assert.equal(faq[0].mainEntity[i].name, question);
      assert.equal(faq[0].mainEntity[i].acceptedAnswer.text, answer);
    }
  }
});

test('indexable pages describe their canonical identity and software publisher', () => {
  for (const [url, page] of pages) {
    const blocks = attr(page.html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g).map(JSON.parse);
    if (/noindex/.test(page.meta.robots || '')) {
      assert.deepEqual(blocks, []);
      continue;
    }
    const identity = blocks.find(b => b['@id'] === SITE_URL + url + '#webpage');
    assert.ok(identity, url);
    assert.equal(identity.url, SITE_URL + url);
    assert.equal(identity.publisher['@id'], SITE_URL + '/#organization');
    assert.equal(identity.isPartOf['@id'], SITE_URL + '/#website');
    assert.ok(page.html.includes(`property="og:type" content="${page.meta.ogType || 'website'}"`));
    if (page.meta.serviceType) {
      const service = blocks.find(b => b['@id'] === SITE_URL + url + '#service');
      assert.equal(service?.['@type'], 'Service', url);
      assert.equal(service.url, identity.url);
      assert.equal(service.provider['@id'], identity.publisher['@id']);
      assert.equal(service.mainEntityOfPage['@id'], identity['@id']);
    }
    for (const software of blocks.filter(b => b['@type'] === 'SoftwareApplication')) {
      assert.equal(software.mainEntityOfPage['@id'], identity['@id']);
      assert.equal(software.publisher['@id'], SITE_URL + '/#organization');
      assert.ok(!software.aggregateRating && !software.offers, 'no invented ratings or prices');
    }
  }
  for (const page of [load().notFound, load().serverError]) assert.ok(!page.html.includes('application/ld+json'));
});

// ---------------------------------------------------------------- pages
for (const [p] of pages) {
  test(`page ${p}: status, metadata and structure`, async () => {
    const res = await get(p);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const html = await res.text();

    assert.match(html, /<html lang="en-CA">/);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, 'exactly one h1');
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(m => +m[1]);
    assert.equal(levels[0], 1, 'first heading is the h1');
    levels.forEach((h, i) => assert.ok(i === 0 || h <= levels[i - 1] + 1, `heading level skips to h${h}`));
    const title = html.match(/<title>([^<]*)<\/title>/)[1];
    assert.ok(title.length >= 15 && title.length <= 70, `title length ${title.length}: ${title}`);
    const desc = html.match(/<meta name="description" content="([^"]*)"/)[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
    assert.ok(desc.length >= 70 && desc.length <= 170, `description length ${desc.length}`);
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_URL}${p === '/' ? '/' : p}">`), 'canonical');
    assert.match(html, /<meta property="og:image" content="https:\/\/visionperformanceinc\.ca\/assets\/img\/vpi-share\.jpg">/);
    assert.ok(!/\{\{|\}\}/.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')), 'no unresolved template tokens');

    for (const block of attr(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(block);

    const ids = attr(html, /\sid="([^"]+)"/g);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    assert.deepEqual(dupes, [], 'no duplicate ids');
    for (const ref of [...attr(html, /aria-(?:controls|labelledby|describedby)="([^"]+)"/g).flatMap(v => v.split(' ')),
      ...attr(html, /href="#([^"]+)"/g)]) {
      assert.ok(ids.includes(ref), `reference #${ref} resolves`);
    }
    for (const img of html.match(/<img\b[^>]*>/g) || []) assert.match(img, /\salt="/, `img has alt: ${img}`);
    assert.ok(!/\sonclick=|\sonload=|\sonerror=/.test(html), 'no inline event handlers');
    assert.ok(!/\sstyle="/.test(html), 'no inline style attributes (CSP)');
  });
}

test('every page has a unique title and meta description', () => {
  for (const re of [/<title>([^<]*)<\/title>/, /<meta name="description" content="([^"]*)"/]) {
    const seen = new Map();
    for (const [p, { html }] of pages) {
      const v = html.match(re)[1];
      assert.ok(!seen.has(v), `${p} duplicates ${seen.get(v)}: ${v}`);
      seen.set(v, p);
    }
  }
});

test('internal links resolve to real pages, anchors and assets', async () => {
  const targets = new Set([...pages.keys(), '/portal', '/corporate-profile']);
  const problems = [];
  for (const [p, page] of pages) {
    for (const href of attr(page.html, /href="(\/[^"]*)"/g)) {
      const [pathPart, hash] = href.replace(/&amp;/g, '&').split('#');
      const clean = pathPart.split('?')[0];
      if (clean.startsWith('/assets/') || clean.startsWith('/images/')) {
        if (!fs.existsSync(path.join(__dirname, '..', 'public', clean))) problems.push(`${p} → missing asset ${clean}`);
        continue;
      }
      if (!targets.has(clean)) { problems.push(`${p} → ${href}`); continue; }
      if (hash && !pages.get(clean).html.includes(`id="${hash}"`)) problems.push(`${p} → ${href} (anchor missing)`);
    }
  }
  assert.deepEqual(problems, []);
});

test('SVG is used only for interface glyphs; imagery is photographic', () => {
  const UI = new Set(['i-arrow', 'i-external', 'i-chevron', 'i-menu', 'i-close']);
  for (const [p, page] of pages) {
    for (const id of attr(page.html, /<use href="#([^"]+)"/g)) assert.ok(UI.has(id), `${p}: decorative icon #${id}`);
    const svgs = (page.html.match(/<svg\b[^>]*>/g) || []).filter(s => !/class="icon/.test(s) && !/class="icon-sprite"/.test(s));
    assert.deepEqual(svgs, [], `${p}: non-icon <svg>`);
    for (const src of attr(page.html, /<img\b[^>]*\ssrc="([^"]+)"/g)) {
      assert.ok(src.startsWith('/') || src.startsWith('https://images.unsplash.com/'), `${p}: image host ${src}`);
    }
  }
  const css = fs.readFileSync(path.join(__dirname, '../public/assets/css/site.css'), 'utf8');
  assert.ok(!/image\/svg/.test(css), 'no SVG data URIs in CSS');
});

test('every photo has alt text and a credit, and every style card has a photo', () => {
  const { photos } = require('../views/data/photos');
  for (const [key, p] of Object.entries(photos)) {
    assert.match(p.id, /^photo-[\da-f-]+$/, key);
    assert.ok(p.alt && p.alt.length > 10, `${key} alt`);
    assert.ok(p.credit && p.slug, `${key} credit`);
  }
  const { styles } = require('../views/data/eyewear-styles');
  for (const s of styles) assert.ok(photos[s.photo], `${s.id} photo`);
});

test('no registered photo shows a third-party company logo', () => {
  // Stock photos where workers' PPE carries real companies' branding: showing them
  // would imply client relationships VPI doesn't have.
  const branded = {
    'ZH8Rsiz34t0': 'Imperial Oil / Esso logos on the hard hat',
    'gyrKtgqMChY': 'cpac logos on both hard hats',
  };
  const { photos } = require('../views/data/photos');
  for (const [key, p] of Object.entries(photos)) {
    assert.ok(!branded[p.slug], `${key}: ${branded[p.slug]}`);
  }
});

test('links to product sites and other external sites open in a new tab', () => {
  let productLinks = 0;
  for (const [p, page] of pages) {
    for (const [, attrs, inner] of page.html.matchAll(/<a\b([^>]*\shref="https?:\/\/[^"]+"[^>]*)>([\s\S]*?)<\/a>/g)) {
      if (/href="https:\/\/(safetyos|mires)\./.test(attrs)) productLinks++;
      assert.match(attrs, /\starget="_blank"/, `${p}: ${attrs}`);
      assert.match(attrs, /\srel="[^"]*noopener/, `${p}: ${attrs}`);
      assert.match(inner, /new tab/, `${p}: link text should announce the new tab`);
    }
  }
  assert.ok(productLinks > 20, 'product links found');
});

test('every icon referenced exists in the sprite', () => {
  const sprite = fs.readFileSync(path.join(__dirname, '../views/partials/icons.html'), 'utf8');
  for (const [, page] of pages) {
    for (const id of attr(page.html, /<use href="#([^"]+)"/g)) assert.ok(sprite.includes(`id="${id}"`), `icon ${id}`);
  }
});

// ---------------------------------------------------------------- truthfulness guards
const FORBIDDEN = [
  [/verified (client )?reviews?/i, 'unverified testimonials'],
  [/testimonial/i, 'testimonials'],
  [/CSA[\s-]*Z94\.3[\s-]*(certified|compliant)/i, 'CSA certification claim'],
  [/our (licensed )?optometrists/i, 'clinician claim'],
  [/licensed optometrists (on staff|registered)/i, 'clinician claim'],
  [/our (edmonton )?clinic\b/i, 'clinic claim'],
  [/\$\s?\d/, 'pricing'],
  [/\bROI\b|savings calculator/i, 'ROI calculator'],
  [/carbon[\s-]neutral|carbon offset|bio-acetate|lens recycling/i, 'sustainability claim'],
  [/free trial|satisfaction guarantee|no questions asked/i, 'offer/guarantee'],
  [/PIPEDA[\s-]compliant/i, 'compliance badge'],
  [/single sign-on|\bSSO\b/i, 'unimplemented feature'],
  [/(serving|serves|on-site|services) (professionals )?across Canada/i, 'national coverage claim'],
  [/nationwide/i, 'national coverage claim'],
  [/trusted by/i, 'social proof claim'],
  [/supply partners?|our suppliers/i, 'supplier relationship claim'],
  [/app\.visionperformanceinc\.ca/i, 'internal Command Centre link'],
];
test('no unverified claims or internal links are published', () => {
  const hits = [];
  for (const [p, page] of pages) {
    const text = textOf(page.html) + ' ' + attr(page.html, /href="([^"]+)"/g).join(' ');
    for (const [re, why] of FORBIDDEN) if (re.test(text)) hits.push(`${p}: ${why} (${text.match(re)[0]})`);
  }
  assert.deepEqual(hits, []);
});

test('employer programs and mobile clinics carry their current status labels', () => {
  assert.match(pages.get('/mobile-clinics').html, /status--planned/);
  assert.match(pages.get('/mobile-clinics').html, /not yet operating/i);
  for (const p of ['/solutions/occupational-vision', '/solutions/prescription-safety-eyewear',
    '/solutions/visual-ergonomics', '/solutions/workplace-eye-health']) {
    assert.match(pages.get(p).html, /status--available/, p);
  }
  assert.match(pages.get('/technology/operations').html, /Not offered for sale/);
  assert.match(pages.get('/about').html, /Lunettes Emporium[\s\S]{0,200}not yet open/);
});

test('eyewear style data has no prices, certifications or product claims', () => {
  const { styles, lensFeatures } = require('../views/data/eyewear-styles');
  const text = JSON.stringify([styles.map(s => ({ ...s, svg: '' })), lensFeatures]);
  assert.ok(!/\$\s?\d|certified|compliant|guarantee/i.test(text));
  for (const s of styles) assert.deepEqual(s.frames, [], `${s.id}: frames must come from a signed supplier`);
});

// ---------------------------------------------------------------- routing
test('legacy URLs redirect permanently', async () => {
  const cases = {
    '/shop': '/solutions/prescription-safety-eyewear/styles', '/book': '/contact', '/learn': '/resources',
    '/mobile': '/mobile-clinics', '/industrial': '/solutions/occupational-vision', '/index.html': '/',
    '/about/': '/about', '/portal.html': '/portal',
  };
  for (const [from, to] of Object.entries(cases)) {
    const res = await get(from);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), to, from);
  }
});

test('unknown pages return a real 404', async () => {
  const res = await get('/no-such-page', { headers: { accept: 'text/html' } });
  assert.equal(res.status, 404);
  assert.match(await res.text(), /We couldn't find that page/);
  assert.equal((await get('/api/nope')).status, 404);
});

test('sitemap lists indexable pages only; robots points to it', async () => {
  const xml = await (await get('/sitemap.xml')).text();
  for (const [p, page] of pages) {
    const listed = xml.includes(`<loc>${SITE_URL}${p === '/' ? '/' : p}</loc>`);
    if (/noindex/.test(page.meta.robots || '') || page.meta.sitemap === false) assert.ok(!listed, `${p} excluded`);
    else assert.ok(listed, `${p} listed`);
  }
  const guideUrl = SITE_URL + '/resources/occupational-vision-program-guide';
  assert.ok(xml.includes(`<loc>${guideUrl}</loc><lastmod>`));
  for (const [, lastmod] of xml.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)) {
    assert.match(lastmod, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Date(lastmod).toISOString().slice(0, 10), lastmod);
  }
  assert.ok(!/portal|staff|thank-you/.test(xml));
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/visionperformanceinc\.ca\/sitemap\.xml/);
});

test('portal and staff stay reachable but are not indexed', async () => {
  for (const p of ['/portal', '/staff']) {
    const res = await get(p);
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', p);
    assert.match(await res.text(), /name="robots" content="noindex/);
  }
});

test('security headers are set on corporate pages', async () => {
  const res = await get('/');
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /script-src-attr 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('permissions-policy'), /camera=\(\)/);
});

test('hashed assets are served with long-lived caching', async () => {
  const html = await (await get('/')).text();
  const css = html.match(/href="(\/assets\/css\/site\.css\?v=[a-f0-9]+)"/)[1];
  const res = await get(css);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /immutable/);
  const js = html.match(/src="(\/assets\/js\/site\.js\?v=[a-f0-9]+)"/)[1];
  assert.equal((await get(js)).status, 200);
});

test('client script parses', () => {
  new vm.Script(fs.readFileSync(path.join(__dirname, '../public/assets/js/site.js'), 'utf8'));
});

test('owner decisions: no phone number, no footer client sign-in, softened reply time', () => {
  for (const [p, { html }] of pages) {
    assert.ok(!/tel:|886-4397/.test(html), `${p}: phone number is published`);
    assert.ok(!/Client sign-in|href="\/portal"/.test(html), `${p}: links to the client portal`);
    assert.ok(!/one business day/i.test(html), `${p}: one-business-day promise`);
  }
  assert.ok(!/one business day/i.test(fs.readFileSync(path.join(__dirname, '../public/assets/js/site.js'), 'utf8')));
  assert.ok(pages.get('/privacy').html.includes('href="mailto:info@visionperformanceinc.ca?subject=Privacy%20request"'));
});

test('company address is Leduc, published consistently', () => {
  for (const [p, { html }] of pages) {
    assert.ok(!/Edmonton, Alberta|addressLocality":"Edmonton/.test(html), `${p}: still says Edmonton, Alberta`);
    if (!/class="site-footer"/.test(html)) continue;
    assert.match(html, /4810 50th Ave<br>Suite #410<br>Leduc, AB T9E 6X9/, `${p}: footer address`);
  }
  for (const p of ['/contact', '/about', '/privacy']) assert.match(pages.get(p).html, /Leduc, AB T9E 6X9<\/address>/, `${p} shows the address`);
  const org = pages.get('/').html.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema.org","@type":"Organization"[\s\S]*?)<\/script>/);
  assert.ok(org, 'Organization JSON-LD on /');
  assert.deepStrictEqual(JSON.parse(org[1]).address, { '@type': 'PostalAddress', streetAddress: '4810 50th Ave, Suite #410', addressLocality: 'Leduc', addressRegion: 'AB', postalCode: 'T9E 6X9', addressCountry: 'CA' });
});

test('stylesheet has no dangling selectors', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/assets/css/site.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/[\w\]\)]\s*\r?\n\s*\.[\w-]+\s*\{/.test(css.replace(/,\s*\r?\n/g, ', ')), 'a selector line runs into the next rule');
});

// ------------------------------------------------------ corporate profile
// Standalone flipbook generated by the brochure project (tools/build_flipbook.py --web).
test('corporate profile flipbook: served under the strict CSP, with every file it needs', async () => {
  const res = await get('/corporate-profile');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('cache-control'), /must-revalidate/);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'/);
  assert.ok(!/unsafe-inline/.test(csp), 'no unsafe-inline for the flipbook');
  const html = await res.text();

  // Nothing the CSP would block: no inline code, <style>, style attributes or event handlers.
  for (const tag of html.match(/<script\b[^>]*>/g)) {
    assert.ok(/\ssrc="/.test(tag) || /type="application\/json"/.test(tag), `inline script: ${tag}`);
  }
  assert.ok(!/<style\b/.test(html), '<style> element');
  assert.ok(!/\sstyle="/.test(html), 'style attribute');
  assert.ok(!/\son[a-z]+="/.test(html), 'inline event handler');

  assert.match(html, /<link rel="canonical" href="https:\/\/visionperformanceinc\.ca\/corporate-profile">/);
  assert.match(html, /property="og:image" content="https:\/\/visionperformanceinc\.ca\/assets\/corporate-profile\/og-image\.jpg\?v=[a-f0-9]+"/);
  assert.match(html, /<a href="\/"[^>]*><img[^>]+alt="Vision Performance Inc\. home"/, 'logo links home');

  const exists = u => fs.existsSync(path.join(__dirname, '..', 'public', u.split('?')[0]));
  for (const u of attr(html, /(?:src|href|content)="(\/assets\/[^"]+)"/g)) assert.ok(exists(u), `missing ${u}`);

  const data = JSON.parse(html.match(/<script type="application\/json" id="fb-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.count, 32);
  assert.equal(data.pages.length, 32);
  assert.equal(data.base, '/assets/corporate-profile/');
  assert.match(data.v, /^\?v=[a-f0-9]{10}$/);
  for (const ed of ['light', 'dark']) {
    assert.ok(exists(data.pdf[ed]), `missing ${ed} PDF`);
    assert.ok(!/[A-Z]/.test(data.pdf[ed]), 'lowercase paths (mixed case redirects)');
    for (const size of ['s', 'm', 'l']) {
      for (let n = 1; n <= 32; n++) assert.ok(exists(`${data.base}pages/${ed}/${size}/p${String(n).padStart(2, '0')}.webp`), `${ed}/${size}/p${n}`);
    }
  }
  const img = await get(`${data.base}pages/light/m/p01.webp${data.v}`);
  assert.equal(img.status, 200);
  assert.match(img.headers.get('cache-control'), /immutable/);
  const pdf = await get(data.pdf.light);
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /application\/pdf/);

  new vm.Script(fs.readFileSync(path.join(__dirname, '../public/assets/corporate-profile/flipbook.js'), 'utf8'));

  const xml = await (await get('/sitemap.xml')).text();
  assert.ok(xml.includes(`<loc>${SITE_URL}/corporate-profile</loc>`), 'in the sitemap');
  for (const p of ['/resources', '/about']) assert.match(pages.get(p).html, /href="\/corporate-profile"/, `${p} links to it`);
});

test('analytics stay off without a token, and switch on with disclosure when one is set', async () => {
  const { analytics } = require('../lib/analytics');
  for (const bad of [undefined, '', 'not-a-token', '<script>'.padEnd(32, 'a')]) assert.equal(analytics(bad).enabled, false);
  for (const [p, { html }] of pages) assert.ok(!/cloudflareinsights/.test(html), `${p}: analytics loaded without a token`);
  assert.ok(!/cloudflareinsights/.test((await get('/')).headers.get('content-security-policy')));

  // Reload the page registry with a token set: the beacon and the privacy notice appear together.
  const token = 'a'.repeat(32);
  process.env.CF_ANALYTICS_TOKEN = token;
  for (const m of ['../lib/analytics', '../lib/pages']) delete require.cache[require.resolve(m)];
  try {
    const withToken = require('../lib/pages').load().pages;
    for (const [p, { html }] of withToken) assert.ok(html.includes(`"token": "${token}"`), `${p}: beacon missing`);
    assert.match(withToken.get('/privacy').html, /Cloudflare Web Analytics/);
    assert.equal(analytics(token).scriptSrc[0], 'https://static.cloudflareinsights.com');
  } finally {
    delete process.env.CF_ANALYTICS_TOKEN;
    for (const m of ['../lib/analytics', '../lib/pages']) delete require.cache[require.resolve(m)];
  }
});

test('resource cards open complete, indexable guides rather than request forms', () => {
  const resourceHtml = pages.get('/resources').html;
  const links = attr(resourceHtml, /class="card__more" href="([^"]+)"/g);
  const guides = [...pages.entries()].filter(([url, page]) => url.startsWith('/resources/') && page.meta.ogType === 'article').map(([url]) => url);
  assert.deepEqual([...links].sort(), guides.sort(), 'the resource hub links to every guide once');
  for (const url of links) {
    assert.ok(url.startsWith('/resources/'), url);
    const guide = pages.get(url);
    assert.ok(guide, url);
    assert.equal(guide.meta.ogType, 'article');
    assert.ok(!/noindex/.test(guide.meta.robots || ''), url);
    assert.match(guide.html, /<article class="section"/);
    assert.match(guide.html, /aria-label="Guide contents"/);
    assert.match(guide.html, /id="sources"/);
    assert.match(guide.html, /href="https:\/\//);
  }
  assert.ok(!resourceHtml.includes('Request this guide'));
  for (const [url] of pages) {
    if (!url.startsWith('/resources/')) continue;
    const article = pages.get(url).meta.schema.find(s => s['@type'] === 'Article');
    assert.equal(article.mainEntityOfPage['@id'], SITE_URL + url + '#webpage');
    assert.equal(article.author.name, 'Vision Performance Inc.');
  }
});

// ---------------------------------------------------------------- forms
const post = (p, body, type = 'application/json', accept = 'application/json') => fetch(base + p, {
  method: 'POST', redirect: 'manual',
  headers: { 'Content-Type': type, Accept: accept },
  body: type === 'application/json' ? JSON.stringify(body) : new URLSearchParams(body).toString(),
});
const valid = { name: 'Test Person', email: 'test@example.com', topic: 'occupational-vision', message: 'Hello', organization: 'Acme', role: 'HSE Manager', phone: '' };

test('contact API validates input', async () => {
  assert.equal((await post('/api/contact', { ...valid, name: '' })).status, 400);
  assert.equal((await post('/api/contact', { ...valid, email: 'not-an-email' })).status, 400);
  assert.equal((await post('/api/contact', { ...valid, topic: 'nonsense' })).status, 400);
  assert.equal((await post('/api/contact', { ...valid, phone: 'call me maybe' })).status, 400);
});

test('contact API accepts a valid enquiry (JSON and no-JS form post)', async () => {
  const res = await post('/api/contact', valid);
  assert.equal(res.status, 200);
  assert.ok((await res.json()).message);
  const form = await post('/api/contact', valid, 'application/x-www-form-urlencoded', 'text/html,application/xhtml+xml');
  assert.equal(form.status, 303);
  assert.equal(form.headers.get('location'), '/contact/thank-you');
});

test('contact API silently drops honeypot submissions', async () => {
  const res = await post('/api/contact', { ...valid, website: 'http://spam.example' });
  assert.equal(res.status, 200);
});

// Bot defences: what each kind of submission actually sends (the mailer keeps an outbox when RESEND_API_KEY is unset).
const { outbox } = require('../lib/mailer');
async function sentBy(body) {
  const before = outbox.length;
  const res = await post('/api/contact', body);
  assert.equal(res.status, 200, 'every outcome looks like success to the sender');
  return outbox.slice(before);
}
const TEAM = 'info@visionperformanceinc.ca';

test('a honeypot or a too-fast submission sends no email at all', async () => {
  assert.deepEqual(await sentBy({ ...valid, website: 'http://spam.example', formFillMs: '9000' }), []);
  assert.deepEqual(await sentBy({ ...valid, formFillMs: '800' }), []);
});

test('a person who took time gets the auto-reply, and the enquiry goes to the team inbox', async () => {
  const sent = await sentBy({ ...valid, formFillMs: '12000' });
  assert.deepEqual(sent.map(m => m.to), [TEAM, valid.email]);
  assert.match(sent[1].subject, /We received your message/);
});

test('without a fill time, or with links in the message, the team still gets it but no auto-reply is sent', async () => {
  for (const body of [{ ...valid }, { ...valid, formFillMs: '12000', message: 'Best prices at http://spam.example' }, { ...valid, formFillMs: '12000', name: 'Visit www.spam.example' }]) {
    const sent = await sentBy(body);
    assert.deepEqual(sent.map(m => m.to), [TEAM], JSON.stringify(body));
  }
});

test('the contact form carries the fill-time field the script sets on submit', () => {
  const formHtml = fs.readFileSync(path.join(__dirname, '../views/partials/contact-form.html'), 'utf8');
  assert.match(formHtml, /<input type="hidden" name="formFillMs"[^>]*data-fill-ms>/);
  const js = fs.readFileSync(path.join(__dirname, '../public/assets/js/site.js'), 'utf8');
  assert.match(js, /fillMs\.value = String\(Date\.now\(\) - formOpenedAt\)/);
});

test('contact topics match the form options', () => {
  const { TOPICS } = require('../routes/contact');
  const formHtml = fs.readFileSync(path.join(__dirname, '../views/partials/contact-form.html'), 'utf8');
  const options = attr(formHtml, /<option value="([^"]+)"/g);
  assert.deepEqual(options.sort(), Object.keys(TOPICS).sort());
});

test('retired enquiry endpoints of the old site return 410', async () => {
  for (const p of ['/api/appointment', '/api/mobile', '/api/corporate']) {
    assert.equal((await post(p, { name: 'x', email: 'x@example.com' })).status, 410, p);
  }
});

// ---------------------------------------------------------------- canonicalization
const http = require('http');
const rawGet = (p, host) => new Promise((resolve, reject) => {
  const u = new URL(base + p);
  http.get({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: { Host: host } }, res => {
    res.resume();
    resolve({ status: res.statusCode, location: res.headers.location });
  }).on('error', reject);
});

test('non-canonical hosts redirect permanently to the same path on visionperformanceinc.ca', async () => {
  for (const host of ['visionperformanceinc.com', 'www.visionperformanceinc.com', 'www.visionperformanceinc.ca', 'vision-performance.onrender.com']) {
    const r = await rawGet('/about?x=1', host);
    assert.equal(r.status, 301, host);
    assert.equal(r.location, 'https://visionperformanceinc.ca/about?x=1', host);
  }
  assert.equal((await rawGet('/about', 'visionperformanceinc.ca')).status, 200);
  assert.equal((await rawGet('/health', 'internal-host')).status, 200, 'health check is exempt');
});

test('mixed-case URLs redirect to lowercase; retired legacy assets are gone', async () => {
  const r = await get('/About?ref=x');
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/about?ref=x');
  for (const p of ['/app.js', '/van.webp']) assert.equal((await get(p)).status, 410, p);
  for (const p of ['/favicon.png', '/images/logo-badge.png', '/images/logo-dark-alt.png']) {
    assert.notEqual((await get(p)).status, 200, `${p} no longer public`);
  }
});

test('error pages have no canonical URL; server errors never leak details', async () => {
  const html = await (await get('/missing-page', { headers: { accept: 'text/html' } })).text();
  assert.ok(!/rel="canonical"/.test(html), '404 has no canonical');
  assert.ok(!/og:url/.test(html), '404 has no og:url');
  for (const href of ['href="/"', 'href="/solutions"', 'href="/technology"', 'safetyos.visionperformanceinc.ca', 'mires.visionperformanceinc.ca', 'href="/contact"']) {
    assert.ok(html.includes(href), `404 links to ${href}`);
  }
  const bad = await fetch(base + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(await bad.json()), ['error']);
});

test('lookalike origins are rejected by the API origin check', async () => {
  const res = await fetch(base + '/api/contact', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://visionperformanceinc.ca.evil.example' }, body: JSON.stringify(valid),
  });
  assert.equal(res.status, 403);
});

test('referrer policy lets product sites see referrals without full URLs', async () => {
  assert.equal((await get('/')).headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('cross-origin API posts are rejected', async () => {
  const res = await fetch(base + '/api/contact', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify(valid),
  });
  assert.equal(res.status, 403);
});

// ---------------------------------------------------------------- auth hardening
test('admin API rejects missing or wrong keys', async () => {
  const res = await fetch(base + '/api/admin/companies', { headers: { 'x-admin-key': 'guess' } });
  assert.equal(res.status, 403);
  assert.equal((await fetch(base + '/api/admin/companies')).status, 403);
});

test('production never signs cookies with the published development secret', () => {
  const crypto = require('crypto');
  const auth = require('../lib/auth');
  const env = { NODE_ENV: process.env.NODE_ENV, SESSION_SECRET: process.env.SESSION_SECRET };
  const warn = console.warn;
  try {
    console.warn = () => {};
    process.env.NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    let cookie = '';
    auth.setAuthCookie({ setHeader: (_k, v) => { cookie = v; } }, { id: 1, role: 'admin' });
    const token = cookie.split(';')[0].split('=')[1];
    const [data, sig] = [token.slice(0, token.lastIndexOf('.')), token.slice(token.lastIndexOf('.') + 1)];
    const forged = crypto.createHmac('sha256', 'vpi-dev-secret-change-me').update(data).digest('base64url');
    assert.notEqual(sig, forged);
  } finally {
    console.warn = warn;
    process.env.NODE_ENV = env.NODE_ENV;
    if (env.SESSION_SECRET) process.env.SESSION_SECRET = env.SESSION_SECRET;
  }
});


test('homepage corrections and dedicated company FAQ', () => {
  const home = pages.get('/').html;
  const faq = pages.get('/faq').html;
  assert.ok(!home.includes('id="search-answers-title"'));
  const blocks = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.ok(!blocks.some(b => b['@type'] === 'FAQPage'));
  assert.ok(faq.includes('What does Vision Performance Inc. do?'));
  assert.match(home, /Careers<\/a><\/li>\s*<li><a href="\/faq">FAQs/);
  assert.ok(home.includes('home-occupational-vision-960.webp'));
  assert.ok(!home.includes('worksite-vision-concept-960.webp'));
  assert.ok(!/SafetyOST|MiresT/.test(home));
  assert.ok(!home.includes('VPI is planning mobile vision clinics'));
});
