import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyRejection, validateCases, executeGuest } from '../bin/local-binding-evidence.mjs';

const good = { status: 1, signal: null, stderr: 'source: 1:1: E_CONST: invalid constant' };
test('exact semantic rejection', () => verifyRejection(good, false, 'E_CONST', 'source'));
for (const [name, patch, artifact] of [
  ['signal', { status: null, signal: 'SIGSEGV' }, false],
  ['crash exit', { status: 101 }, false],
  ['successful process', { status: 0 }, false],
  ['diagnostic substring', { stderr: 'E_CONST_OVERFLOW' }, false],
  ['fallback', { stderr: 'E_CONST E_SYNTAX' }, false],
  ['artifact', {}, true],
  ['timeout', { error: new Error('ETIMEDOUT') }, false],
]) test('rejects ' + name, () => assert.throws(() => verifyRejection({ ...good, ...patch }, artifact, 'E_CONST', 'source')));
const row = { id: 'case-1', kind: 'pass', path: 'fixtures/bindings/pass/case-1.atto', expected_exit: 42 };
test('valid inventory', () => validateCases([row], 'bindings', 1));
for (const [name, rows, count] of [
  ['duplicate', [row, row], 2],
  ['duplicate path', [row, { ...row, id: 'case-2' }], 2],
  ['traversal', [{ ...row, path: 'fixtures/bindings/pass/../bad.atto' }], 1],
  ['artifact traversal', [{ ...row, id: '../bad' }], 1],
  ['wrong count', [], 1],
  ['unknown kind', [{ ...row, kind: 'skip' }], 1],
]) test('rejects ' + name, () => assert.throws(() => validateCases(rows, 'bindings', count)));
// Synthetic binary, not compiler output. One i64 main and one i32 panic global.
function wasm(body, panic = 0) {
  const str = s => [s.length, ...Buffer.from(s)];
  const sec = (id, x) => [id, x.length, ...x];
  const code = [0, ...body];
  return Buffer.from([0,97,115,109,1,0,0,0,...sec(1,[1,0x60,0,1,0x7e]),...sec(3,[1,0]),
    ...sec(6,[1,0x7f,1,0x41,panic,0x0b]),...sec(7,[2,...str('main'),0,0,...str('panic_code'),3,0]),
    ...sec(10,[1,code.length,...code])]);
}
function withGuest(bytes, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'binding-evidence-'));
  try { const path = join(dir, 'guest.wasm'); writeFileSync(path, bytes); return fn(path); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
test('actual synthetic guest', () => withGuest(wasm([0x42,42,0x0b]), p => executeGuest(p,42)));
test('wrong exit', () => withGuest(wasm([0x42,41,0x0b]), p => assert.throws(() => executeGuest(p,42), /wrong guest result/)));
test('panic', () => withGuest(wasm([0x42,42,0x0b],1), p => assert.throws(() => executeGuest(p,42), /guest panic/)));
test('infinite loop', () => withGuest(wasm([0x03,0x40,0x0c,0,0x0b,0x42,42,0x0b]), p => assert.throws(() => executeGuest(p,42,500), e => e.code === 'ETIMEDOUT')));
