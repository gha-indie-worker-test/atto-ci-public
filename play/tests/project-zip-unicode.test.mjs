import test from 'node:test';
import assert from 'node:assert/strict';
import { projectZip } from '../create/project-zip.js';

test('ZIP preserves valid Unicode and rejects isolated surrogates without data loss', async () => {
  const valid = ['', 'café', '😀', '\u0000', '\r\n', '\ufeff', 'a\u0301', '\u{10ffff}'];
  for (const text of valid) {
    const path = 'src/demo.atto';
    const bytes = new Uint8Array(await projectZip([[path, text]]).arrayBuffer());
    const view = new DataView(bytes.buffer);
    const start = 30 + view.getUint16(26, true);
    const end = start + view.getUint32(18, true);
    assert.equal(new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes.subarray(start, end)), text);
  }
  for (const text of ['\ud800', '\udfff', 'a\ud800b', '\ud800\ud800', '\udfff\ud800']) {
    assert.throws(() => projectZip([['main.atto', text]]), /invalid Unicode/);
    assert.throws(() => projectZip([['bad' + text + '.atto', '']]), /invalid Unicode/);
    assert.equal(JSON.parse(JSON.stringify({text})).text, text);
  }
});
