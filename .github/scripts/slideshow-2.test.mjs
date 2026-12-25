import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { Script } from 'node:vm';
import { PUBLICATION_ASSETS, MAX_ASSET_BYTES } from './package-playground.mjs';

const read = name => readFileSync(new URL('../../slideshow-2/' + name, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('slideshow.css');
const js = read('slideshow.js');

test('slideshow-2 is an exact allowlisted asset set', () => {
  assert.deepEqual(PUBLICATION_ASSETS.filter(x => x.startsWith('slideshow-2/')), [
    'slideshow-2/index.html', 'slideshow-2/slideshow.css', 'slideshow-2/slideshow.js'
  ]);
  for (const name of PUBLICATION_ASSETS.filter(x => x.startsWith('slideshow-2/'))) {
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

test('slide 5 explains why Deno Deploy could not succeed, honestly', () => {
  const deno = html.slice(html.indexOf('id="slide-5"'), html.indexOf('id="slide-6"'));
  assert.match(deno, /Deno Deploy/);
  assert.match(deno, /April 2027/);
  assert.match(deno, /deno\.com\/blog\/cloudflare/);
  assert.match(deno, /design target/);
  assert.match(deno, /TenantVMs/);
  assert.match(deno, /Hot deploy/);
});

test('final slide assigns every developer to two compilers, first names only', () => {
  const assign = html.slice(html.indexOf('id="slide-23"'), html.indexOf('</main>'));
  const devs = ['Abishek', 'Anas A.', 'Anton FS', 'Kirtika G.', 'Ganesh B.', 'Marcell W.', 'Muzzamil H.', 'Qasim H.'];
  for (const dev of devs) assert.match(assign, new RegExp(dev.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  for (const repo of ['rs', 'llvm', 'cranelift', 'java', 'net', 'js', 'rust', 'forge'])
    assert.match(assign, new RegExp('github\\.com/atto-lang/atto-source\\.' + repo + '"'));
  assert.equal([...assign.matchAll(/<tr><th scope="row">/g)].length, 8);
  // No personal email addresses and no full names on the public page.
  assert.doesNotMatch(html, /@gmail\.com/i);
  for (const full of ['Abhishek', 'Anas Achouri', 'Force Security', 'G Kirtika', 'Ganesh Kumar B', 'Marcell Winkler', 'Muzzamil Hissan', 'Qasim Hassan'])
    assert.doesNotMatch(html, new RegExp(full));
  assert.match(assign, /Who owns what/);
});

test('slide 3 explains five market forces and Atto responses', () => {
  const slide = html.slice(html.indexOf('id="slide-3"'), html.indexOf('id="slide-4"'));
  assert.equal([...slide.matchAll(/<tr><th scope="row">/g)].length, 5);
  for (const phrase of ['Hardware is still expensive', 'AI agents', 'TenantVMs', 'AOT hot deployment', 'self-hosted']) assert.ok(slide.includes(phrase));
});

test('vision preserves trend chart and engineering proof', () => {
  for (const phrase of ['Eight trends converge', 'Mar 2027', '#dc2626', 'Engineering the proof', 'NOT_EXECUTED', 'atto-compilers-parity-testing']) assert.ok(html.includes(phrase));
  // The trend chart is drawn by slideshow.js from data-* markup inside #trend-chart.
  const chart = html.slice(html.indexOf('id="trend-chart"'), html.indexOf('</svg>', html.indexOf('id="trend-chart"')));
  const trends = [...chart.matchAll(/<g data-trend="([^"]+)" data-color="(#[0-9a-f]{6})" data-points="([^"]+)"/g)];
  assert.equal(trends.length, 8);
  for (const [, name, , points] of trends) {
    const pts = points.split(',').map(p => p.trim().split(/\s+/).map(Number));
    assert.ok(pts.length >= 4 && pts.every(([x, y]) => x >= 2016 && x <= 2030 && y >= 0 && y <= 100), name);
    assert.ok(pts.every((p, i) => i === 0 || p[0] > pts[i - 1][0]), name + ' years ascending');
  }
  assert.match(chart, /data-trend="Atto \(hypothetical\)" data-color="#dc2626"[^>]*data-hypothetical=""/);
  assert.ok([...chart.matchAll(/<g data-t="[0-9.]+" data-when="[^"]+" data-label="[^"]+"><title>[^<]+<\/title><\/g>/g)].length >= 25);
  assert.match(js, /function initTrendChart\(\)/);
});

test('CSP and local-only JS and CSS retain the release boundary', () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'/);
  assert.equal([...html.matchAll(/<script\b/gi)].length, 1);
  assert.match(html, /<script src="\.\/slideshow\.js" defer><\/script>/);
  assert.doesNotMatch(html, /\sstyle=|<[^>]+\bon[a-z]+\s*=|<iframe\b|<object\b|<embed\b|javascript\s*:/i);
  assert.doesNotMatch(css, /@import\b|url\s*\(/i);
  assert.doesNotMatch(js, /\beval\s*\(|\bFunction\s*\(|\bfetch\s*\(|XMLHttpRequest|WebSocket|innerHTML\s*=|document\.write|\bimport\s*\(/);
  assert.ok(Buffer.byteLength(js) <= 16384);
  assert.doesNotThrow(() => new Script(js, { filename: 'slideshow-2/slideshow.js' }));
  assert.match(css, /@media print/);
  assert.match(css, /prefers-reduced-motion/);
});


test('arrow navigation works even when a footer button or link has focus', () => {
  const handler = js.slice(js.indexOf('document.addEventListener("keydown"'), js.indexOf('full.hidden'));
  const moves = [];
  class Element { constructor(kind) { this.kind = kind; } closest(selector) { return selector.split(',').includes(this.kind) ? this : null; } }
  let listener;
  const document = { addEventListener(type, fn) { assert.equal(type, 'keydown'); listener = fn; } };
  const current = 4, slides = Array(23), show = (i, focus) => moves.push([i, focus]);
  // Execute the actual registered handler in an isolated VM.
  new Script(handler).runInNewContext({ document, Element, current, slides, show });
  const send = (key, kind, extra = {}) => { let prevented = false; listener({ key, target: new Element(kind), preventDefault() { prevented = true; }, ...extra }); return prevented; };
  assert.equal(send('ArrowRight', 'button'), true);
  assert.equal(send('ArrowLeft', 'a'), true);
  assert.equal(send('ArrowRight', 'input'), false);
  assert.equal(send('ArrowLeft', 'button', { altKey: true }), false);
  assert.equal(send(' ', 'button'), false);
  assert.deepEqual(moves, [[5, true], [3, true]]);
});

 test('operational lifecycle slides remain present', () => {
 for (const phrase of ['Make deployment boring','Upgrade actors without fear','Debug distributed systems like local applications','Build on the infrastructure that came before','AcmeTls','Wake-time migration','atto sim --seed 42','SpacetimeDB']) assert.ok(html.includes(phrase), phrase);
 });
