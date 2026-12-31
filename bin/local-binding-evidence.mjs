import assert from 'node:assert/strict';
import { requirePrimaryDiagnostic } from './local-binding-diagnostic.mjs';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function verifyRejection(run, artifactExists, diagnostic, source) {
  if (run.error) throw run.error;
  assert.equal(run.signal, null, 'compiler terminated by signal');
  assert.equal(run.status, 1, 'expected compiler semantic rejection (exit 1)');
  assert.equal(artifactExists, false, 'rejected source emitted an artifact');
  requirePrimaryDiagnostic(run.stderr, source, diagnostic);
}

export function validateCases(cases, family, count) {
  assert.ok(Array.isArray(cases) && cases.length === count, 'unexpected case count');
  const ids = new Set(), paths = new Set();
  for (const item of cases) {
    assert.match(item.id, /^[a-z0-9_-]+$/);
    assert.ok(!ids.has(item.id) && !paths.has(item.path), 'duplicate case identity');
    ids.add(item.id); paths.add(item.path);
    assert.ok(item.kind === 'pass' || item.kind === 'fail', 'unknown case kind');
    assert.match(item.path, new RegExp('^fixtures/' + family + '/' + item.kind + '/[a-z0-9_-]+\\.atto$'));
    if (item.kind === 'pass') assert.ok(Number.isSafeInteger(item.expected_exit), 'invalid expected exit');
    else assert.match(item.expected_error, /^E_[A-Z0-9_]+$/);
  }
}

export function executeGuest(artifact, expected, timeout = 5000) {
  assert.ok(Number.isSafeInteger(expected), 'invalid expected exit');
  assert.ok(Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 30000, 'invalid timeout');
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--guest-worker', artifact, String(expected)],
    { encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 65536 });
  if (result.error) throw result.error;
  assert.equal(result.signal, null, 'guest terminated by signal');
  assert.equal(result.status, 0, 'guest failed: ' + result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, 'LOCAL_BINDING_GUEST_OK\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--guest-worker') {
  const bytes = readFileSync(process.argv[3]);
  assert.ok(WebAssembly.validate(bytes), 'invalid guest Wasm');
  const mod = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(mod), [], 'unexpected host imports');
  const instance = new WebAssembly.Instance(mod, {});
  assert.equal(typeof instance.exports.main, 'function', 'missing guest main');
  assert.equal(instance.exports.main(), BigInt(process.argv[4]), 'wrong guest result');
  assert.ok(instance.exports.panic_code instanceof WebAssembly.Global, 'missing panic global');
  assert.equal(instance.exports.panic_code.value, 0, 'guest panic');
  process.stdout.write('LOCAL_BINDING_GUEST_OK\n');
}
