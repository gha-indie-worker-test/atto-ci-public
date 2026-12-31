import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

// Fixed historical examples only. Host Unicode version is reported, not pinned
// to the proposed language profile. This is NOT a compiler/guest/UCD test.
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const samples = [
  ['', 0, 0, 0], ['hello', 5, 5, 5], ['é', 2, 1, 1],
  ['e\u0301', 3, 2, 1], ['你好😀', 10, 3, 3],
  ['こんにちは', 15, 5, 5], ['🇺🇸', 8, 2, 1],
  ['👨‍👩‍👧‍👦', 25, 7, 1], ['नमस्ते', 18, 6, 3],
  ['\0', 1, 1, 1], ['\uFEFF', 3, 1, 1], ['𠮷', 4, 1, 1],
  ['\r\n', 2, 2, 1], ['\u{10FFFF}', 4, 1, 1],
];
const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
let checks = 0;
for (const [s, bytes, scalars, graphemes] of samples) {
  assert.equal(Buffer.byteLength(s), bytes);
  assert.equal([...s].length, scalars);
  assert.equal([...segmenter.segment(s)].length, graphemes);
  assert.equal(decode(Buffer.from(s)), s);
  checks += 4;
}
const identifiers = /^(?:\p{XID_Start}|_)\p{XID_Continue}*$/u;
for (const s of ['α', '〇', '𠮷', '価格', 'こんにちは', '안녕하세요', 'привет', 'مرحبا', 'नमस्ते', 'café', 'cafe\u0301', '_a', 'a2']) {
  assert.ok(identifiers.test(s)); checks++;
}
for (const s of ['', '2a', '\u0301e', '😀', 'a-b', 'a\u202E']) {
  assert.ok(!identifiers.test(s)); checks++;
}
assert.equal('café'.normalize('NFC'), 'cafe\u0301'.normalize('NFC'));
assert.notEqual('é', 'e\u0301');
assert.notEqual('A'.normalize('NFC'), 'a'.normalize('NFC'));
assert.notEqual('Ａ'.normalize('NFC'), 'A'.normalize('NFC'));
assert.equal('Ａ'.normalize('NFKC'), 'A');
checks += 5;
const invalid = ['80', 'c080', 'c1bf', 'e08080', 'eda080', 'edbfbf', 'f0808080', 'f4908080', 'f5808080', 'ff', 'c2', 'e282', 'f09f98'];
for (const hex of invalid) {
  assert.throws(() => decode(Buffer.from(hex, 'hex')), TypeError); checks++;
}
// Scalar sweep: one stream, preserving leading BOM and all scalar values.
const chunks = [];
for (let cp = 0; cp <= 0x10ffff; cp++) {
  if (cp >= 0xd800 && cp <= 0xdfff) continue;
  chunks.push(String.fromCodePoint(cp));
}
const all = chunks.join('');
const decoded = decode(Buffer.from(all));
assert.equal(decoded, all);
let cp = 0, scalarCount = 0;
for (const c of decoded) {
  if (cp === 0xd800) cp = 0xe000;
  assert.equal(c.codePointAt(0), cp++);
  scalarCount++;
}
assert.equal(scalarCount, 1112064);
console.log(JSON.stringify({ fixedChecks: checks, scalarCount, node: process.version, unicode: process.versions.unicode, icu: process.versions.icu, scope: 'HOST_ONLY' }));
