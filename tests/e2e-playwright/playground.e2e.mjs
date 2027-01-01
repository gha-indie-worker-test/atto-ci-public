/** The playground as a visitor uses it, in Chromium, Firefox and WebKit.
 * play/tests/browser-e2e.mjs covers Chromium in depth; this file is about the
 * engines it never runs in. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ENGINES, launch, startSite, watch } from './harness.mjs';

const FIB = `fnc fib(int n): int {
  if n < 2 do
    return n;
  fi
  return fib(n - 1) + fib(n - 2);
}

pub fnc main(): int {
  stdio.println(fib(12));
  return 0;
}
`;

let site;
before(async () => { site = await startSite(); });
after(async () => { await site?.close(); });

async function openPlayground(t, engine) {
  const browser = await launch(engine);
  t.after(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems = watch(page, site.base);
  await page.goto(site.base + '/play/');
  await waitForStatus(page, 'Ready');
  return { browser, context, page, problems };
}
const waitForStatus = (page, text) => page.waitForFunction(
  expected => document.getElementById('status').textContent === expected, text, { timeout: 20_000 });
async function run(page, source) {
  await page.fill('#source', source);
  await page.click('#run');
  await page.waitForFunction(() => ['success', 'error'].includes(document.getElementById('summary').dataset.kind),
    null, { timeout: 30_000 });
  return { kind: await page.locator('#summary').getAttribute('data-kind'),
    output: await page.locator('#output').textContent(),
    diagnostics: await page.locator('#diagnostics').textContent() };
}

for (const engine of ENGINES) {
  test(engine + ': typed source compiles, runs, and downloads as real WebAssembly', async t => {
    const { page, problems } = await openPlayground(t, engine);
    const result = await run(page, FIB);
    assert.equal(result.kind, 'success', JSON.stringify(result));
    assert.match(result.output, /(^|\D)144(\D|$)/);

    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
    assert.equal(download.suggestedFilename(), 'main.wasm');
    const bytes = await readFile(await download.path());
    assert.ok(WebAssembly.validate(bytes), 'downloaded file is valid WebAssembly');
    const shown = Number((await page.locator('#bytes').textContent()).replace(/\D/g, ''));
    assert.equal(shown, bytes.length, 'the size on screen is the size of the file');
    assert.deepEqual(problems, []);
  });

  test(engine + ': a type error is reported and leaves nothing to download', async t => {
    const { page } = await openPlayground(t, engine);
    assert.equal((await run(page, FIB)).kind, 'success');
    const broken = await run(page, 'pub fnc main(): int {\n  val n: int = "twelve";\n  return n;\n}\n');
    assert.equal(broken.kind, 'error', JSON.stringify(broken));
    assert.notEqual(broken.diagnostics.trim(), '');
    assert.notEqual(broken.diagnostics.trim(), 'No diagnostics.');
    assert.ok(await page.locator('#download').isDisabled(), 'the earlier program is no longer offered');
    assert.doesNotMatch(broken.output, /144/, 'the earlier output is gone');
  });

  test(engine + ': a shared link carries the exact source and does not run it', async t => {
    const { page, context } = await openPlayground(t, engine);
    const source = 'pub fnc main(): int {\n  stdio.println("naïve ☃ 🦙");\n  return 0;\n}\n';
    await page.fill('#source', source);
    await page.click('#share');
    await page.waitForURL(/#code=/);
    const other = await context.newPage();
    await other.goto(page.url());
    await waitForStatus(other, 'Ready');
    assert.equal(await other.locator('#source').inputValue(), source);
    assert.ok(await other.locator('#download').isDisabled(), 'opening a link must not execute it');
    assert.match((await run(other, source)).output, /naïve ☃ 🦙/);
  });

  test(engine + ': a damaged share link says so and loads nothing', async t => {
    const { page } = await openPlayground(t, engine);
    await page.goto('about:blank');
    await page.goto(site.base + '/play/?example=lambdas&run=1#code=____x');
    await waitForStatus(page, 'Invalid share link');
    assert.ok(await page.locator('#download').isDisabled());
  });

  test(engine + ': the syntax theme is remembered after a reload', async t => {
    const { page } = await openPlayground(t, engine);
    await page.selectOption('[data-editor-theme-picker]', 'vim');
    await page.reload();
    assert.equal(await page.locator('html').getAttribute('data-editor-theme'), 'vim');
    assert.equal(await page.locator('[data-editor-theme-picker]').inputValue(), 'vim');
  });
}
