import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const page = readFileSync(new URL('../../contributing/index.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../../assets/contributing-search.js', import.meta.url), 'utf8');
const cards = [...page.matchAll(/<section class="contrib-card" id="([^"]+)" data-keywords="([^"]*)">([\s\S]*?)<\/section>/g)];
const chips = [...page.matchAll(/<li class="contrib-chip"><a href="#([^"]+)">/g)];

test('all contributor sections are numbered, uniquely addressable and linked', () => {
  assert.ok(cards.length >= 34);
  const ids = cards.map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(chips.map(m => m[1]), ids);
  cards.forEach((m, i) => {
    assert.ok(m[2].trim());
    assert.ok(m[3].includes('<span class="contrib-num">' + (i + 1) + '</span>'));
  });
  assert.equal(page.split('<script src="../assets/contributing-search.js" defer></script>').length, 2);
});

test('syntax blocks are escaped and core examples are present', () => {
  const blocks = [...page.matchAll(/<pre tabindex="0"><code>([\s\S]*?)<\/code><\/pre>/g)];
  assert.ok(blocks.length >= 36);
  for (const [, source] of blocks) assert.doesNotMatch(source, /[<>]/);
  const examples = blocks.map(m => m[1]).join('\n');
  for (const snippet of ['define actor Counter as', 'declare actor Foo implements Bar',
    'mtd (', 'spawn Reader() pipe', '|&gt;', 'match', '^ seq', 'if ready then',
    'import namespace', 'const x := 5;', '.{', '(:,', '{||}', '.(', '(||)',
    'fnc int &lt;-', 'rpipe', 'Some(', 'lt! a', 'Borrow&lt;T, lt=a&gt;', 'pub ⧖ fnc', 'pub ∂ fnc', 'Vector&lt;int&gt;', '.appended(11)', '...(3 of int', 'type T = &lt;type=int', 'return maybe', 'defer log(', 'set x = 7;', 'ref! value', 'deref! ptr', 'unref! ptr', 'const fnc exactly_zero', 'type Binary = Fnc&lt;', 'fnc identity&lt;T&gt;', '#user_id', 'connection.on(#complete']) assert.ok(examples.includes(snippet), snippet);
});

// Execute the actual browser script, not a duplicate filtering implementation.
// This deliberately small DOM double is not a substitute for Chromium.
function harness(sourceScript = script) {
  const node = (extra = {}) => ({
    hidden: false, listeners: new Map(), ...extra,
    addEventListener(name, fn) { this.listeners.set(name, fn); },
    fire(name, event = {}) { this.listeners.get(name)?.(event); }
  });
  const status = node({ textContent: '' });
  const input = node({ value: '' });
  const models = cards.map(m => {
    const heading = node({ focused: false, setAttribute(k, v) { this[k] = v; },
      focus() { this.focused = true; } });
    return node({ id: m[1], textContent: m[3].replace(/<[^>]*>/g, ' '), scrolled: false,
      getAttribute(k) { assert.equal(k, 'data-keywords'); return m[2]; },
      querySelector(k) { assert.equal(k, 'h2'); return heading; },
      scrollIntoView() { this.scrolled = true; }, heading });
  });
  const nav = chips.map(m => node({ querySelector(k) {
    assert.equal(k, 'a[href^="#"]');
    return { getAttribute(key) { assert.equal(key, 'href'); return '#' + m[1]; } };
  }}));
  const document = {
    getElementById(id) { return id === 'contrib-search' ? input :
      id === 'contrib-status' ? status : models.find(m => m.id === id) ?? null; },
    querySelectorAll(selector) {
      if (selector === '#contrib-sections > section.contrib-card') return models;
      if (selector === '.contrib-chip') return nav;
      assert.fail('Unexpected selector: ' + selector);
    }
  };
  vm.runInNewContext(sourceScript, { document }, { timeout: 1000 });
  return { input, status, models, nav };
}

test('search filters real section text and mirrors chip visibility', () => {
  const { input, status, models, nav } = harness();
  input.value = '  ReCoRd   delimiter  ';
  input.fire('input');
  const visible = models.filter(m => !m.hidden);
  assert.ok(visible.length > 0 && visible.length < models.length);
  assert.ok(visible.some(m => m.id === 'record-delimiters'));
  assert.deepEqual(nav.map(n => n.hidden), models.map(m => m.hidden));
  assert.equal(status.textContent, visible.length === 1 ? '1 matching section.' : visible.length + ' matching sections.');
  input.value = 'not-a-real-section-000000';
  input.fire('input');
  assert.ok(models.every(m => m.hidden));
  assert.ok(nav.every(n => n.hidden));
  assert.equal(status.textContent, 'No matching sections.');
  input.fire('keydown', { key: 'Escape' });
  assert.equal(input.value, '');
  assert.ok(models.every(m => !m.hidden));
  assert.ok(nav.every(n => !n.hidden));
  assert.equal(status.textContent, '');
});

test('Enter scrolls and focuses first visible heading; chip clears query', () => {
  const { input, models, nav } = harness();
  input.value = 'record delimiter';
  input.fire('input');
  const first = models.find(m => !m.hidden);
  assert.ok(first);
  let prevented = false;
  input.fire('keydown', { key: 'Enter', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(first.scrolled, true);
  assert.equal(first.heading.focused, true);
  assert.equal(first.heading.tabindex, '-1');
  const firstIndex = models.indexOf(first);
  nav[firstIndex].fire('click');
  assert.equal(input.value, '');
  assert.ok(models.every(m => !m.hidden));
  assert.ok(nav.every(n => !n.hidden));
});

test('no search input is a harmless progressive-enhancement no-op', () => {
  vm.runInNewContext(script, { document: { getElementById() { return null; } } }, { timeout: 1000 });
});

test('chip visibility assertion detects the historical href-on-list-item defect', () => {
  const before = 'var anchor = chip.querySelector(\'a[href^="#"]\');';
  assert.ok(script.includes(before), 'expected production anchor resolution');
  const mutated = script.replace(before, 'var anchor = null;');
  assert.notEqual(mutated, script);
  const { input, models, nav } = harness(mutated);
  input.value = 'not-a-real-section-000000';
  input.fire('input');
  assert.ok(models.every(m => m.hidden));
  assert.ok(nav.every(n => !n.hidden));
  assert.throws(() => assert.deepEqual(nav.map(n => n.hidden), models.map(m => m.hidden)));
});

test('new examples have explicit evidence boundaries and source links', () => {
  for (const [id, path] of [
    ['ownership-effects', 'spec/27-inferred-lifetimes.md'],
    ['aggregate-kinds', 'language/persistent-immutable-collections-v1.md'],
    ['match-patterns', 'language/sequence-pattern-matching-v2.md'],
    ['data-layout', 'language/parametric-bundles-inference-v1.md'],
    ['optional-errors', 'language/maybe-else-defer-v1.md'],
    ['runtime-systems', 'spec/27-channel-immediate-probes.md']
  ]) {
    const section = cards.find(m => m[1] === id);
    assert.ok(section, id);
    assert.ok(section[3].includes('https://github.com/atto-lang/atto-spec/blob/main/' + path), path);
  }
  const verification = cards.find(m => m[1] === 'verification')[3];
  assert.match(verification, /Not qualified/);
  assert.match(verification, /feature-family receipt is not an exact-example receipt/i);
});

test('binding, callable, brand and pipeline additions cite their versioned contracts', () => {
  for (const [id, path] of [
    ['ownership-effects', 'spec/27-implicit-const-and-const-mut.md'],
    ['ownership-effects', 'language/pointer-aot-safety-v1.md'],
    ['function-pipelines', 'language/lambda-return-types-v1.md'],
    ['function-pipelines', 'language/generic-callables-v1.md'],
    ['match-patterns', 'language/markers-brands-and-structural-identity-v1.md'],
    ['actor-pipelines', 'language/pipe-observers-and-io-pipe-v1.md'],
    ['imports', 'language/freestanding-library-layers-v1.md'],
    ['atto-index', 'proposals/incremental-compilation-unit-boundaries-v1.md']
  ]) {
    assert.ok(cards.find(m => m[1] === id)?.[3].includes(
      'https://github.com/atto-lang/atto-spec/blob/main/' + path), path);
  }
});
