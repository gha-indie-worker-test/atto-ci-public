// Source integrity and comparator tests only; never a compiler execution receipt.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../fixtures/debug-macro-v1/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
const cases = new Map(manifest.cases.map(c => [c.id, c]));
const expectedStderr = c => c.records.map(r =>
  '[' + c.name + ':' + r.line + ':' + r.column + ']' +
  (Object.hasOwn(r, 'expression') ? ' ' + r.expression + ' = ' + r.value : '') + '\n'
).join('');

// The caller must independently authenticate the compiler and actually run
// the compiled guest. This comparator cannot establish that provenance.
function compareGuest(c, observation) {
  assert.equal(observation.compiled, true, 'successful compilation required');
  assert.equal(observation.executed, true, 'guest execution required');
  assert.equal(observation.value, c.value, 'guest return value');
  assert.equal(observation.stdout, c.expected_stdout, 'guest stdout');
  assert.equal(observation.stderr, expectedStderr(c), 'guest stderr');
}
function compareRejection(c, observation, positiveControlPassed) {
  assert.equal(positiveControlPassed, true, 'positive macro control must execute');
  assert.equal(observation.compiled, false, 'negative must fail compilation');
  assert.equal(observation.artifactEmitted, false, 'no runnable artifact');
  assert.equal(observation.executed, false, 'negative must not execute');
  assert.equal(observation.diagnosticClass, c.diagnostic_class, 'specific semantic diagnostic');
}
test('unique source pins, profile status and invocation spans', () => {
  assert.equal(manifest.evidence, 'NOT_EXECUTED');
  assert.equal(cases.size, manifest.cases.length);
  assert.equal(manifest.cases.length, 9);
  assert.equal(new Set(manifest.cases.map(c => c.name)).size, cases.size);
  assert.equal(Object.keys(manifest.profiles).length, 12);
  for (const status of Object.values(manifest.profiles)) assert.equal(status, 'NOT_EXECUTED');
  for (const c of cases.values()) {
    assert.match(c.name, /^[a-z-]+\.atto$/);
    const bytes = readFileSync(new URL(c.name, root));
    const header = Buffer.from('blob ' + bytes.length + '\0');
    assert.equal(createHash('sha1').update(header).update(bytes).digest('hex'), c.blob_sha);
    assert.equal(c.status, 'NOT_EXECUTED');
    if (c.outcome === 'return') {
      const lines = bytes.toString('utf8').split('\n');
      for (const r of c.records) {
        const suffix = [...lines[r.line - 1]].slice(r.column - 1).join('');
        assert.ok(suffix.startsWith('expand! dbg('));
        if (Object.hasOwn(r, 'expression')) assert.ok(suffix.startsWith('expand! dbg(syntax expr ' + r.expression + ')'));
      }
    } else {
      assert.equal(c.outcome, 'compile_reject');
      assert.equal(cases.get(c.positive_control).outcome, 'return');
      assert.ok(c.diagnostic_class.startsWith('macro_'));
    }
  }
});
test('exact nested trace ordering and result, rejecting duplicate evaluation', () => {
  const c = cases.get('DBG-05');
  const stderr = '[nested.atto:2:34] 20 + 1 = 21\n[nested.atto:2:10] expand! dbg(syntax expr 20 + 1) * 2 = 42\n';
  const observation = { compiled: true, executed: true, value: 42, stdout: '', stderr };
  compareGuest(c, observation);
  for (const patch of [
    { executed: false }, { compiled: false }, { value: 21 }, { stdout: stderr },
    { stderr: stderr + stderr }, { stderr: stderr.split('\n').filter(Boolean).reverse().join('\n') + '\n' },
    { stderr: stderr.replace('nested.atto', '/private/build/nested.atto') }, { stderr: '' }
  ]) assert.throws(() => compareGuest(c, { ...observation, ...patch }));
});
test('ordinary call has no diagnostic and marker has no fabricated value', () => {
  const base = { compiled: true, executed: true, value: 42, stdout: '' };
  compareGuest(cases.get('DBG-24'), { ...base, stderr: '' });
  compareGuest(cases.get('DBG-02'), { ...base, stderr: '[location.atto:2:3]\n' });
  assert.throws(() => compareGuest(cases.get('DBG-24'), { ...base, stderr: '[ordinary-call.atto:3:10] 42 = 42\n' }));
  assert.throws(() => compareGuest(cases.get('DBG-02'), { ...base, stderr: '[location.atto:2:3] = Unit\n' }));
});
test('negative comparator refuses generic unsupported, artifacts and absent controls', () => {
  for (const c of [cases.get('DBG-25A'), cases.get('DBG-25B')]) {
    const good = { compiled: false, executed: false, artifactEmitted: false, diagnosticClass: c.diagnostic_class };
    compareRejection(c, good, true);
    assert.throws(() => compareRejection(c, good, false));
    for (const patch of [{ diagnosticClass: 'unsupported_syntax' }, { artifactEmitted: true }, { executed: true }, { compiled: true }])
      assert.throws(() => compareRejection(c, { ...good, ...patch }, true));
  }
});
test('observable assignment count, effect order and untaken branches', () => {
  const base = { compiled: true, executed: true, value: 42, stdout: '' };
  const once = cases.get('DBG-03');
  const ordered = cases.get('DBG-04');
  const untaken = cases.get('DBG-06');
  const onceTrace = '[once-only.atto:3:22] counter = counter + 1 = 1\n';
  const orderedTrace = '[ordered-effects.atto:3:19] counter = counter + 1 = 1\n[ordered-effects.atto:4:20] counter = counter + 1 = 2\n';
  compareGuest(once, { ...base, stderr: onceTrace });
  compareGuest(ordered, { ...base, stderr: orderedTrace });
  compareGuest(untaken, { ...base, stderr: '' });
  assert.throws(() => compareGuest(once, { ...base, value: 84, stderr: onceTrace }));
  assert.throws(() => compareGuest(ordered, { ...base, value: 52, stderr: orderedTrace }));
  assert.throws(() => compareGuest(untaken, { ...base, stderr: '[unselected-branch.atto:2:18] 7 = 7\n' }));
});
