import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { Script } from 'node:vm';
import { PUBLICATION_ASSETS, MAX_ASSET_BYTES } from './package-playground.mjs';

const read = name => readFileSync(new URL('../../slideshow/' + name, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('slideshow.css');
const js = read('slideshow.js');

test('the team slideshow is an exact allowlisted asset set', () => {
  assert.deepEqual(PUBLICATION_ASSETS.filter(x => x.startsWith('slideshow/')), [
    'slideshow/index.html', 'slideshow/slideshow.css', 'slideshow/slideshow.js',
    'slideshow/logo-atto-1.png', 'slideshow/logo-atto-2.png',
    'slideshow/logo-atto-red-blue.png', 'slideshow/logo-atto-bluewhite.png'
  ]);
  for (const name of PUBLICATION_ASSETS.filter(x => x.startsWith('slideshow/'))) {
    const size = statSync(new URL('../../' + name, import.meta.url)).size;
    assert.ok(size > 0 && size <= MAX_ASSET_BYTES, name + ' size ' + size);
  }
});

test('twenty-three uniquely numbered, labelled slides with matching footer', () => {
  const ids = [...html.matchAll(/<section id="slide-([0-9]+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(ids, Array.from({ length: 23 }, (_, i) => i + 1));
  for (const i of ids) {
    assert.match(html, new RegExp('aria-labelledby="title-' + i + '"'));
    assert.match(html, new RegExp('<h1 id="title-' + i + '" tabindex="-1">'));
    assert.match(html, new RegExp('ATTO / ' + String(i).padStart(2, '0')));
  }
  assert.match(html, /<output id="count" aria-live="polite">1 \/ 23<\/output>/);
  assert.match(html, /max="23"/);
});

test('slides keep the content the team asked for', () => {
  assert.match(html, /same OS process/);
  const deploy = html.slice(html.indexOf('id="slide-6"'), html.indexOf('id="slide-7"'));
  assert.match(deploy, /<code class="deploy-cmd"><span class="tk-prompt">\$<\/span> atto deploy<\/code>/);
  assert.match(html, /running out of GitHub Actions minutes and budget/);
  assert.match(html, /Qwen/);
  assert.match(html, /no actors, just tasks/);
  assert.match(html, /gpu \{/);
  assert.match(html, /Struct of Arrays/);
  const borrow = html.slice(html.indexOf('id="slide-11"'), html.indexOf('id="slide-12"'));
  assert.match(borrow, /worker\.send\(take! m\)/);
  assert.match(borrow, /m was moved to worker/);
  assert.match(borrow, /copy! jobs\[0\]/);
  assert.doesNotMatch(borrow, /freeze!/);
  assert.match(borrow, /jobs\.remove\(0\)/);
  for (const repo of ['net', 'java', 'llvm', 'cranelift', 'forge', 'rust', 'mini', 'rs', 'wasmtime', 'js', 'atto', 'realtime', 'hdl'])
    assert.match(html, new RegExp('github\\.com/atto-lang/atto-source\\.' + repo + '"'));
  const survey = html.slice(html.indexOf('id="slide-16"'), html.indexOf('id="slide-17"'));
  assert.equal([...survey.matchAll(/<tr><th scope="row">/g)].length, 46);
  assert.match(survey, /Pony/);
  assert.match(survey, /Par Lang/);
  assert.match(survey, /Pia Lang/);
  assert.equal([...html.matchAll(/<img src="\.\/logo-atto-[a-z0-9-]+\.png"/g)].length, 4);
});

test('the actor theory slides stay accurate about status and limits', () => {
  const between = (a, b) => html.slice(html.indexOf('id="slide-' + a + '"'), html.indexOf('id="slide-' + b + '"'));
  const law = between(12, 13), proof = between(13, 14), limits = between(14, 15);
  for (const slide of [law, proof, limits]) assert.match(slide, /THE GRAND ACTOR THEORY/);
  assert.match(law, /href="\/whitepapers\/71-actor-boundary-law\.html"/);
  assert.match(law, /no measured speedup/);
  assert.match(css, /max-width: 760px\) \{ \.split\.code-wide \{ grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(proof, /receive\(ActorMail&lt;Withdraw&gt; message\)/);
  assert.match(proof, /invariant is not Atto syntax yet/);
  assert.match(proof, /rebeca-lang\.org/);
  assert.match(limits, /concurrent by default/);
  assert.match(limits, /Not for a compiler or runtime/);
  assert.match(limits, /Serial does not mean all-or-nothing/);
  assert.match(limits, /CORRECT ACTORS ARE NOT A CORRECT SYSTEM/);
  for (const label of ['Specified, partly implemented', 'Early proofs', 'Proposed']) assert.ok(limits.includes(label), label);
});

test('CSP and local-only JS and CSS retain the release boundary', () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'/);
  assert.equal([...html.matchAll(/<script\b/gi)].length, 1);
  assert.match(html, /<script src="\.\/slideshow\.js" defer><\/script>/);
  assert.doesNotMatch(html, /\sstyle=|<[^>]+\bon[a-z]+\s*=|<iframe\b|<object\b|<embed\b|javascript\s*:/i);
  assert.doesNotMatch(css, /@import\b|url\s*\(/i);
  assert.doesNotMatch(js, /\beval\s*\(|\bFunction\s*\(|\bfetch\s*\(|XMLHttpRequest|WebSocket|innerHTML\s*=|document\.write|\bimport\s*\(/);
  assert.ok(Buffer.byteLength(js) <= 16384);
  assert.doesNotThrow(() => new Script(js, { filename: 'slideshow/slideshow.js' }));
  assert.match(css, /@media print/);
  assert.match(css, /prefers-reduced-motion/);
});
