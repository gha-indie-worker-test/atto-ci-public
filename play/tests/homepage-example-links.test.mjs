import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The root homepage deep-links into the playground via ./play/?example=… URLs.
// example-catalog.test.mjs verifies the preview files themselves, and
// homepage-ecosystem.test.mjs verifies external asset hygiene, but nothing
// cross-checked that every homepage deep link resolves to a real example.
const root = new URL('../', import.meta.url);
const homepage = await readFile(new URL('../index.html', root), 'utf8');

const LINK = /<a href="\.\/play\/\?([^"]*)">([^<]*)<\/a>/g;
const links = [];
for (const match of homepage.matchAll(LINK)) {
  links.push({ query: match[1], text: match[2] });
}

test('homepage deep-links into the playground', () => {
  // Sanity floor: the homepage advertises a substantial playground catalog.
  assert.ok(links.length >= 20, `expected >= 20 play links, found ${links.length}`);
  for (const { text } of links) {
    assert.ok(text.trim().length > 0, 'link text must not be empty');
  }
});

test('every homepage play link carries an example and only known query parameters', () => {
  assert.ok(links.length > 0);
  for (const { query, text } of links) {
    const params = new URLSearchParams(query.replaceAll('&amp;', '&'));
    const keys = [...params.keys()].sort();
    assert.deepEqual(keys, ['example', 'run'],
      `unexpected query keys [${keys}] for "${text}"`);
    assert.equal(params.get('run'), '1', `"${text}" should request a run`);
    assert.ok((params.get('example') ?? '').length > 0, `"${text}" has empty example`);
  }
});

test('every homepage play example resolves to a committed example file', async () => {
  const seen = new Set();
  for (const { query, text } of links) {
    const example = new URLSearchParams(query.replaceAll('&amp;', '&')).get('example');
    // URL-encoded slashes (preview%2F…) are valid; decode before resolving.
    const name = decodeURIComponent(example);
    assert.ok(!name.startsWith('/') && !name.includes('..'),
      `"${text}" example path escapes the examples directory: ${name}`);
    const file = new URL(`examples/${name}.atto`, root);
    let source;
    try {
      source = await readFile(file, 'utf8');
    } catch {
      assert.fail(`"${text}" links play/?example=${example} but examples/${name}.atto is missing`);
    }
    assert.ok(source.trim().length > 0, `examples/${name}.atto is empty`);
    seen.add(name);
  }
  // The catalog should not be a pile of duplicates.
  assert.ok(seen.size >= 15, `only ${seen.size} distinct examples linked`);
});

test('homepage play links cover the flagship preview examples', () => {
  const linked = links.map(({ query }) =>
    decodeURIComponent(new URLSearchParams(query.replaceAll('&amp;', '&')).get('example')));
  // A few canonical entries that every visitor should reach from the homepage.
  for (const flagship of ['preview/boolean-operators', 'preview/lambdas', 'preview/trap', 'preview/defer-recover']) {
    assert.ok(linked.includes(flagship), `homepage no longer links ${flagship}`);
  }
});