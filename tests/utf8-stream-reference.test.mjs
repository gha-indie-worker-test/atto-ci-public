import assert from 'node:assert/strict';
import test from 'node:test';

// Host oracle only. No Atto guest or Unicode property-table claim.
const enc = new TextEncoder();
const decode = chunks => {
  const d = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  return chunks.map(c => d.decode(c, { stream: true })).join('') + d.decode();
};

test('every valid Unicode scalar at every interior UTF-8 split', () => {
  let checks = 0;
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const s = String.fromCodePoint(cp), b = enc.encode(s);
    for (let i = 1; i < b.length; i++) {
      assert.equal(decode([b.subarray(0, i), b.subarray(i)]), s);
      checks++;
    }
  }
  assert.equal(checks, 3270528);
});

test('invalid scalar and EOF truncation at every split', () => {
  const bad = ['c080','e08080','eda080','edbfbf','f0808080','f4908080',
    'f5808080','f09f','e282','f09f4180','e228a1','c2','80'];
  let checks = 0;
  for (const hex of bad) {
    const b = Buffer.from(hex, 'hex');
    for (let i = 0; i <= b.length; i++) {
      assert.throws(() => decode([b.subarray(0, i), b.subarray(i)]), TypeError);
      checks++;
    }
  }
  assert.equal(checks, 49);
});

test('empty chunks and multi-scalar streams preserve exact text', () => {
  const s = '\ufeffA\u0000e\u0301\u{20bb7}\u{1f600}\r\n';
  const b = enc.encode(s), empty = new Uint8Array();
  for (let i = 0; i <= b.length; i++) {
    for (let j = i; j <= b.length; j++) {
      assert.equal(decode([empty, b.subarray(0, i), empty,
        b.subarray(i, j), empty, b.subarray(j), empty]), s);
    }
  }
  assert.notEqual(s, s.normalize('NFC'));
});
