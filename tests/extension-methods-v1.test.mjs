// Host-only checks of the extension-method corpus and its runner. These do not
// compile Atto; see fixtures/extension-methods-v1/README.md for guest runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../fixtures/extension-methods-v1/', import.meta.url));
const { cases } = JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'));
const valid = cases.filter((c) => 'result' in c);
const invalid = cases.filter((c) => 'reject' in c);

test('cases are unique, complete and limited to int and bool receivers', () => {
  assert.deepEqual([cases.length, valid.length, invalid.length], [58, 20, 38]);
  assert.equal(new Set(cases.map((c) => c.name)).size, cases.length);
  for (const c of cases) {
    assert.match(c.name, /^[a-z0-9-]+$/);
    assert.match(c.rule, /^[DICS]\d$/, c.name);
    const source = Object.values(c.files).flat().join('\n');
    assert.ok(c.files['main.atto'].join('\n').includes('pub fnc main(): int'), c.name);
    assert.doesNotMatch(source, /\bstruct\b|%/, c.name);
    for (const [, path] of source.matchAll(/from "\.\/([^"]+)"/g)) assert.ok(path in c.files, `${c.name}: ${path}`);
  }
});

test('every rejection is paired with a valid control', () => {
  for (const c of invalid) {
    assert.ok(c.reject === null || /^E_[A-Z_]+$/.test(c.reject), c.name);
    assert.ok(valid.some((v) => v.name === c.control), c.name);
  }
});

function runWith(body) {
  const dir = mkdtempSync(join(tmpdir(), 'atto-extension-adapter-'));
  try {
    writeFileSync(join(dir, 'adapter.mjs'), `import { readFileSync } from 'node:fs';
      const { cases } = JSON.parse(readFileSync(${JSON.stringify(join(root, 'cases.json'))}, 'utf8'));
      const ideal = ({ dir }) => {
        const main = readFileSync(dir + '/main.atto', 'utf8');
        const c = cases.find((c) => Object.entries(c.files).every(([path, lines]) => {
          try { return readFileSync(dir + '/' + path, 'utf8') === lines.join('\\n') + '\\n'; } catch { return false; }
        }));
        return 'result' in c
          ? { status: 'ran', result: BigInt(c.result), stdout: (c.stdout ?? []).map((l) => l + '\\n').join('') }
          : { status: 'rejected', code: c.reject ?? 'E_TYPE', artifact: false };
      };
      export default () => (input) => { const r = ideal(input); ${body} };`);
    const run = spawnSync(process.execPath, [join(root, 'run.mjs'), join(dir, 'adapter.mjs')], { encoding: 'utf8' });
    return [run.status, run.stdout.trim().split('\n').at(-1).split(': ')[1]];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the runner accepts a correct backend and nothing less', () => {
  assert.deepEqual(runWith('return r;'), [0, '58 passed, 0 failed, 0 not executed']);
  const broken = {
    'wrong result': "return r.status === 'ran' ? { ...r, result: r.result + 1n } : r;",
    'wrong output': "return r.status === 'ran' ? { ...r, stdout: 'x' } : r;",
    'wrong diagnostic': "return r.status === 'rejected' ? { ...r, code: 'E_OTHER' } : r;",
    'leaked artifact': "return r.status === 'rejected' ? { ...r, artifact: true } : r;",
    'accepts everything': "return { status: 'ran', result: 0n, stdout: '' };",
    crash: "throw new Error('crash');",
  };
  for (const [name, body] of Object.entries(broken)) assert.equal(runWith(body)[0], 1, name);
});

test('a backend without the feature earns no rejection credit', () => {
  assert.deepEqual(runWith("return { status: 'unsupported', reason: 'none' };"),
    [2, '0 passed, 0 failed, 58 not executed']);
  assert.deepEqual(runWith("return { status: 'rejected', code: 'E_SYNTAX', artifact: false };"),
    [1, '0 passed, 20 failed, 38 not executed']);
});
