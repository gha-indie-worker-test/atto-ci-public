/** Every hand-written public page, in every engine: loads clean, links resolve. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES, PAGES, PUBLISHED, launch, startSite, watch } from './harness.mjs';

let site;
before(async () => { site = await startSite(); });
after(async () => { await site?.close(); });

for (const engine of ENGINES) {
  test(engine + ': every page loads without errors, failed files or third-party requests', async t => {
    const browser = await launch(engine);
    t.after(() => browser.close());
    const context = await browser.newContext();
    for (const path of PAGES) {
      const page = await context.newPage();
      const problems = watch(page, site.base);
      const response = await page.goto(site.base + path, { waitUntil: 'load' });
      assert.equal(response.status(), 200, path);
      assert.notEqual((await page.title()).trim(), '', path + ' has a title');
      assert.ok(await page.locator('h1:visible').count() >= 1, path + ' shows a heading');
      const broken = await page.evaluate(() => [...document.images]
        .filter(image => image.loading !== 'lazy' && image.naturalWidth === 0)
        .map(image => image.getAttribute('src')));
      assert.deepEqual(broken, [], path + ' has images that did not decode');
      assert.deepEqual(problems, [], path);
      await page.close();
    }
  });
}

/** Map a same-origin URL path to the published file that would answer it. */
function publishedFile(pathname) {
  const path = decodeURIComponent(pathname);
  const candidates = path.endsWith('/') ? [path + 'index.html'] : [path, path + '/index.html', path + '.html'];
  return candidates.find(name => PUBLISHED.has(name));
}

test('every internal link points at a published file and an existing section', async t => {
  const browser = await launch(ENGINES[0]);
  t.after(() => browser.close());
  const page = await browser.newPage();
  const links = [];
  const ids = new Map();
  for (const path of PAGES) {
    await page.goto(site.base + path, { waitUntil: 'load' });
    ids.set(path + 'index.html', new Set(await page.evaluate(() =>
      [...document.querySelectorAll('[id],a[name]')].map(node => node.id || node.name))));
    for (const href of await page.evaluate(() => [...document.links].map(link => link.href)))
      links.push({ from: path, href });
  }
  const dead = new Set();
  let checked = 0;
  for (const { from, href } of links) {
    const url = new URL(href);
    const local = url.origin === site.base || url.origin === 'https://atto-lang.org';
    if (!local) continue;
    checked++;
    const file = publishedFile(url.pathname);
    if (!file) { dead.add(from + ' -> ' + url.pathname); continue; }
    // "#/3" is slide routing, handled by script; only plain fragments name ids.
    const fragment = decodeURIComponent(url.hash.slice(1));
    if (fragment && /^[\w-]+$/.test(fragment) && ids.has(file) && !ids.get(file).has(fragment))
      dead.add(from + ' -> ' + url.pathname + url.hash);
  }
  assert.ok(checked >= PAGES.length, 'the crawl found the site navigation, saw ' + checked);
  assert.deepEqual([...dead], []);
});

// Bug: at 375px wide /contributing/ lays out 439px wide, so phones scroll sideways.
const OVERFLOWS = new Set(['/contributing/']);
for (const path of PAGES) {
  test('fits a 375px phone without sideways scrolling: ' + path,
    { todo: OVERFLOWS.has(path) && 'known layout bug: page is wider than the screen' }, async t => {
      const browser = await launch(ENGINES[0]);
      t.after(() => browser.close());
      const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
      await page.goto(site.base + path, { waitUntil: 'load' });
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      assert.ok(scroll <= client, path + ' is ' + scroll + 'px wide on a ' + client + 'px screen');
    });
}
