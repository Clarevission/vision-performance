'use strict';
// End-to-end user journeys in a real browser (installed Chrome via playwright-core).
// Runs against a local in-process server by default; set E2E_BASE to target another
// environment (read-only journeys only — the form submission is skipped off-localhost).
// Run with `npm run test:e2e`.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');

process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.CONTACT_RATE_LIMIT = '100';
// The API only accepts same-origin posts from http://localhost:$PORT, so listen on that port.
process.env.PORT = process.env.E2E_PORT || '3101';

let server, base, browser;
const remote = !!process.env.E2E_BASE;
const silence = console.log;

before(async () => {
  if (remote) base = process.env.E2E_BASE.replace(/\/$/, '');
  else {
    console.log = () => {}; // the mailer logs enquiries to the console when Resend isn't configured
    const app = require('../../server');
    server = app.listen(Number(process.env.PORT));
    await new Promise(r => server.once('listening', r));
    base = `http://localhost:${server.address().port}`;
  }
  browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || 'chrome' });
});

after(async () => {
  await browser?.close();
  console.log = silence;
  if (server) {
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    await require('../../lib/db').end();
  }
});

async function page(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  // Optional offline fixture for restricted test runners. Normal runs still load the real photography.
  if (process.env.E2E_OFFLINE_IMAGES === '1') {
    await ctx.route('https://images.unsplash.com/**', route => route.fulfill({ path: path.join(__dirname, '../../public/assets/img/vpi-share.jpg'), contentType: 'image/jpeg' }));
  }
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text()); });
  p.done = async () => { await ctx.close(); assert.deepEqual(errors, [], 'no console errors'); };
  return p;
}

test('planning downloads and navigation occupy separate aligned rows', async () => {
  for (const width of [1440, 1024, 768, 390, 320]) {
    const p=await page({width,height:900});
    await p.goto(base+'/solutions/program-planning');
    const rows=await p.locator('main article.card').evaluateAll(cards=>cards.map(card=>{
      const box=el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}};
      return {card:box(card),pdf:box(card.querySelector('a[href$=".pdf"]')),formats:box(card.querySelector('.download-formats')),navigation:box(card.querySelector('.kit-navigation')),links:[...card.querySelectorAll('.download-formats a,.kit-navigation a')].map(box)};
    }));
    assert.equal(rows.length,4);
    for (const row of rows) {
      assert.ok(row.pdf.bottom+8<=row.formats.top,`${width}: file formats below PDF`);
      assert.ok(row.formats.bottom+8<=row.navigation.top,`${width}: navigation below formats`);
      assert.ok(Math.abs(row.links[1].top-row.links[2].top)<=1,`${width}: navigation links aligned`);
      for(const link of row.links)assert.ok(link.left>=row.card.left&&link.right<=row.card.right,`${width}: links fit card`);
    }
    if(Math.abs(rows[0].card.top-rows[1].card.top)<=1)assert.ok(Math.abs(rows[0].pdf.top-rows[1].pdf.top)<=1,`${width}: adjacent PDF buttons aligned`);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,`${width}: no horizontal overflow`);
    await p.done();
  }
});

test('employer planning: download four kits and enquire on desktop and mobile', async () => {
  const topics = ['occupational-vision', 'safety-eyewear', 'visual-ergonomics', 'workplace-eye-health'];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const p = await page(viewport);
    await p.goto(base + '/solutions/program-planning');
    const links = p.locator('main a[download]');
    assert.equal(await links.count(), 8);
    assert.equal(await p.locator('main a[href$=".md"]').count(), 0);
    for (let i = 0; i < 8; i++) {
      const pending = p.waitForEvent('download');
      await links.nth(i).click();
      const download = await pending;
      assert.match(download.suggestedFilename(), /-planning-kit-v1-5\.(?:pdf|docx)$/);
      assert.equal(await download.failure(), null);
    }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1);
    for (const topic of topics) {
      await p.goto(base + '/solutions/program-planning');
      await p.locator(`main .card a[href="/contact?topic=${topic}"]`).click();
      await p.waitForURL(`**/contact?topic=${topic}`);
      await p.waitForFunction(value => document.querySelector('#cf-topic')?.value === value, topic);
      assert.equal(await p.inputValue('#cf-topic'), topic);
    }
    await p.done();
  }
});

test('enquiry routes keep guidance relevant without replacing a typed message', async () => {
  for (const viewport of [{width:1440,height:900},{width:320,height:740}]) {
    const p=await page(viewport);
    for (const topic of ['safetyos','mires','occupational-vision','partnership']) {
      await p.goto(base+'/contact?topic='+topic+'#contact-title');
      await p.waitForFunction(value=>document.querySelector('#cf-topic')?.value===value,topic);
      assert.ok(await p.locator('[data-enquiry-prompt]').textContent());
      await p.fill('#cf-message','Please help us review our workflow.');
      await p.selectOption('#cf-topic','general');
      assert.equal(await p.inputValue('#cf-message'),'Please help us review our workflow.');
      assert.match(await p.textContent('[data-enquiry-title]'),/useful starting point/);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,'contact fits viewport');
    }
    for (const product of ['safetyos','mires']) {
      await p.goto(base+'/technology/'+product+'#product-walkthrough');
      assert.equal(await p.locator('.workflow-strip li').count(),3);
      await p.locator('.product-walkthrough details summary').first().click();
      assert.equal(await p.locator('.product-walkthrough details').first().getAttribute('open'),'');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,'product fits viewport');
    }
    await p.done();
  }
});

test('employer: home → occupational vision → contact with topic preselected', async () => {
  const p = await page();
  await p.goto(base + '/');
  await p.click('.primary-nav__trigger[aria-controls="menu-solutions"]');
  await p.click('#menu-solutions a[href="/solutions/occupational-vision"]');
  await p.waitForURL('**/solutions/occupational-vision');
  assert.match(await p.textContent('h1'), /vision/i);
  await p.getByRole('link', { name: 'Discuss your workplace vision program', exact: true }).click();
  await p.waitForURL('**/contact?topic=occupational-vision#contact-title');
  assert.equal(await p.inputValue('#cf-topic'), 'occupational-vision');
  await p.done();
});

test('mobile clinics are presented as planned, with a way to register interest', async () => {
  const p = await page();
  await p.goto(base + '/mobile-clinics');
  assert.ok(await p.locator('.status--development, .status--planned').count() > 0, 'status label visible');
  assert.ok(await p.locator('main a[href^="/contact"]').count() > 0, 'contact path present');
  await p.done();
});

test('SafetyOS and Mires product links open their sites in a new tab', async () => {
  const p = await page();
  for (const [path, host] of [['/technology/safetyos', 'safetyos.'], ['/technology/mires', 'mires.']]) {
    await p.goto(base + path);
    const link = p.locator(`main a[href*="${host}visionperformanceinc.ca"]`).first();
    assert.equal(await link.getAttribute('target'), '_blank', path);
    assert.match(await link.getAttribute('rel'), /noopener/, path);
    assert.match(await link.textContent(), /new tab/i, `${path}: screen-reader new-tab hint`);
  }
  await p.done();
});

test('safety eyewear: shortlist styles and carry them into an enquiry', async () => {
  const p = await page();
  await p.goto(base + '/solutions/prescription-safety-eyewear/styles');
  const toggles = p.locator('.shortlist-toggle');
  assert.ok(await toggles.count() >= 2);
  await toggles.nth(0).click();
  await toggles.nth(1).click();
  assert.equal(await toggles.nth(0).getAttribute('aria-pressed'), 'true');
  assert.match(await p.textContent('[data-shortlist-count]'), /2 items/);
  const labels = [await toggles.nth(0).getAttribute('data-label'), await toggles.nth(1).getAttribute('data-label')];
  await p.click('[data-shortlist-bar] a[href*="shortlist=1"]');
  await p.waitForURL('**/contact?**');
  assert.equal(await p.inputValue('#cf-topic'), 'safety-eyewear');
  const msg = await p.inputValue('#cf-message');
  for (const label of labels) assert.ok(msg.includes(`- ${label}`), `message lists ${label}`);
  await p.done();
});

test('resources: read every published guide on desktop and mobile', async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const p = await page(viewport);
    await p.goto(base + '/resources');
    const guides = await p.locator('main .resource-card .card__more').evaluateAll(links => links.map(a => a.getAttribute('href')));
    assert.ok(guides.includes('/resources/occupational-vision-program-guide'));
    for (const href of guides) {
      await p.goto(base + '/resources');
      await p.locator(`main .resource-card a[href="${href}"]`).click();
      await p.waitForURL(base + href);
      assert.equal(await p.locator('main article #sources').count(), 1, href);
      await p.locator('nav[aria-label="Guide contents"] a[href="#checklist"]').click();
      await p.waitForURL(base + href + '#checklist');
      assert.equal(await p.locator('#checklist').isVisible(), true, href);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${href}: no horizontal overflow at ${viewport.width}px`);
    }
    await p.done();
  }
});

test('contact form: inline validation, error summary, then successful submission', async () => {
  const p = await page();
  await p.goto(base + '/contact');
  await p.click('form[data-contact-form] [type="submit"]');
  const summary = p.locator('[data-error-summary]');
  assert.equal(await summary.isVisible(), true, 'error summary shown');
  assert.equal(await p.getAttribute('#cf-name', 'aria-invalid'), 'true');
  assert.equal(await p.evaluate(() => document.activeElement.hasAttribute('data-error-summary')), true, 'focus moved to summary');
  if (remote) return p.done(); // never submit to a shared environment
  await p.fill('#cf-name', 'E2E Test');
  await p.fill('#cf-email', 'e2e@example.com');
  await p.selectOption('#cf-topic', 'occupational-vision');
  await p.fill('#cf-message', 'Automated end-to-end test message.');
  await p.click('form[data-contact-form] [type="submit"]');
  await p.waitForFunction(() => document.querySelector('[data-form-status]').textContent.trim().length > 0);
  assert.match(await p.textContent('[data-form-status]'), /Thank you/);
  await p.done();
});

test('mobile navigation opens, is keyboard-closable and reaches every section', async () => {
  const p = await page({ width: 375, height: 812 });
  await p.goto(base + '/');
  const toggle = p.locator('.menu-toggle');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await p.isVisible('#mobile-nav'), true);
  for (const href of ['/solutions', '/technology', '/industries', '/mobile-clinics', '/about', '/resources', '/contact']) {
    assert.ok(await p.locator(`#mobile-nav a[href="${href}"]`).count() > 0, `mobile nav links to ${href}`);
  }
  await p.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await p.isVisible('#mobile-nav'), false);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `no horizontal scroll (${overflow}px)`);
  await p.done();
});

test('keyboard: skip link moves focus to main content', async () => {
  const p = await page();
  await p.goto(base + '/about');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement.className), 'skip-link');
  await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'main');
  await p.done();
});

test('unknown URLs show the helpful 404 page', async () => {
  const p = await page();
  const res = await p.goto(base + '/no-such-page');
  assert.equal(res.status(), 404);
  assert.ok(await p.locator('main a[href="/contact"]').count() > 0);
  await p.done();
});

test('occupational vision search landing leads to the guide and relevant employer enquiry', async () => {
  for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const p = await page(viewport);
    await p.goto(base + '/solutions/occupational-vision');
    assert.match(await p.title(), /Occupational Vision Programs for Alberta Employers/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1);
    await p.getByRole('link', { name: 'Read the employer program guide' }).click();
    await p.waitForURL('**/resources/occupational-vision-program-guide');
    assert.ok(await p.getByRole('heading', { name: 'How to build an occupational vision program' }).isVisible());
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1);
    await p.getByRole('link', { name: 'Discuss your program', exact: true }).click();
    await p.waitForURL('**/contact?topic=occupational-vision#contact-title');
    await p.waitForFunction(() => document.querySelector('#cf-topic')?.value === 'occupational-vision');
    assert.ok(await p.locator('#contact-title').isVisible());
    await p.done();
  }
});
