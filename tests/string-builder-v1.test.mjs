import test from 'node:test';
import assert from 'node:assert/strict';
import { TextDecoder, TextEncoder } from 'node:util';

// Independent host oracle, not an Atto compiler/runtime implementation.
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encode = new TextEncoder();
class FixedBuilder {
  #bytes; #used = 0; #scalars = 0; #live = true;
  constructor(capacity) {
    if (!Number.isSafeInteger(capacity) || capacity < 0 || capacity > 65536) throw new RangeError('capacity');
    this.#bytes = new Uint8Array(capacity);
  }
  #check() { if (!this.#live) throw new Error('moved'); }
  snapshot() { this.#check(); return [decode.decode(this.#bytes.subarray(0, this.#used)), this.#used, this.#scalars, this.#bytes.length]; }
  append(text) {
    this.#check();
    if (typeof text !== 'string' || !text.isWellFormed()) throw new TypeError('scalar');
    // This host oracle allocates; the production fixed builder must not.
    const bytes = encode.encode(text);
    if (bytes.length > this.#bytes.length - this.#used) throw new RangeError('capacity');
    this.#bytes.set(bytes, this.#used);
    this.#used += bytes.length; this.#scalars += [...text].length;
  }
  appendChar(text) {
    this.#check();
    if (typeof text !== 'string' || !text.isWellFormed() || [...text].length !== 1) throw new TypeError('scalar');
    this.append(text);
  }
  appendBytes(bytes, offset = 0, count = bytes.length) {
    this.#check();
    if (!(bytes instanceof Uint8Array) || !Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset < 0 || count < 0 || offset > bytes.length || count > bytes.length - offset) throw new RangeError('range');
    this.append(decode.decode(bytes.subarray(offset, offset + count)));
  }
  line(text = '') { this.append(text + '\n'); }
  clear() { this.#check(); this.#used = this.#scalars = 0; }
  truncate(n) {
    const [text,, len] = this.snapshot();
    if (!Number.isSafeInteger(n) || n < 0 || n > len) throw new RangeError('range');
    this.#used = encode.encode([...text].slice(0, n).join('')).length; this.#scalars = n;
  }
  finish() { const [text] = this.snapshot(); this.#live = false; return text; }
}

test('all Unicode scalar values: char, strict UTF-8 and exact capacity', () => {
  const builder = new FixedBuilder(4);
  let accepted = 0;
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    const s = String.fromCodePoint(cp);
    if (cp >= 0xd800 && cp <= 0xdfff) { assert.throws(() => builder.appendChar(s), TypeError); continue; }
    const width = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    builder.clear(); builder.appendChar(s);
    assert.deepEqual(builder.snapshot(), [s, width, 1, 4]);
    builder.clear(); builder.appendBytes(encode.encode(s));
    assert.deepEqual(builder.snapshot(), [s, width, 1, 4]);
    accepted++;
  }
  assert.equal(accepted, 1112064);
});

test('strict malformed byte sequences and rollback', () => {
  const b = new FixedBuilder(16); b.append('é'); const before = b.snapshot();
  for (const xs of [[0x80], [0xc0,0x80], [0xc1,0xbf], [0xe0,0x80,0x80], [0xed,0xa0,0x80], [0xf4,0x90,0x80,0x80], [0xf5,0x80,0x80,0x80], [0xf0,0x9f,0x8c], [0xff], [0xe2,0x28,0xa1]]) {
    assert.throws(() => b.appendBytes(Uint8Array.from(xs)), TypeError); assert.deepEqual(b.snapshot(), before);
  }
  for (const [o,n] of [[-1,1],[0,-1],[2,0],[0,2],[Number.MAX_SAFE_INTEGER,1],[0,0.5]]) {
    assert.throws(() => b.appendBytes(Uint8Array.of(65),o,n), RangeError); assert.deepEqual(b.snapshot(),before);
  }
});

test('exact-fit, LF atomicity, scalar truncation, snapshot and consume', () => {
  const b = new FixedBuilder(7); b.append('a'); b.appendChar('🌍'); b.appendBytes(Uint8Array.of(0xc3,0xa9));
  const before = b.snapshot(); assert.deepEqual(before,['a🌍é',7,3,7]);
  assert.throws(() => b.line(),RangeError); assert.deepEqual(b.snapshot(),before);
  b.truncate(2); b.line('!'); assert.deepEqual(b.snapshot(),['a🌍!\n',7,4,7]);
  assert.equal(before[0],'a🌍é'); assert.equal(b.finish(),'a🌍!\n');
  assert.throws(() => b.append(''),/moved/); assert.throws(() => b.finish(),/moved/);
});

test('all one- and two-byte inputs: strict complete UTF-8 admission and rollback', () => {
  const b = new FixedBuilder(3); let valid = 0;
  for (const n of [1,2]) for (let i = 0; i < 256 ** n; i++) {
    const xs = n === 1 ? [i] : [i >> 8, i & 255];
    const ok = n === 1 ? xs[0] < 128 : (xs[0] < 128 && xs[1] < 128) || (xs[0] >= 0xc2 && xs[0] <= 0xdf && xs[1] >= 0x80 && xs[1] <= 0xbf);
    b.clear(); b.append('x');
    if (ok) { b.appendBytes(Uint8Array.from(xs)); assert.equal(b.snapshot()[1],1+n); valid++; }
    else { assert.throws(() => b.appendBytes(Uint8Array.from(xs)),TypeError); assert.deepEqual(b.snapshot(),['x',1,1,3]); }
  }
  assert.equal(valid,18432);
});
