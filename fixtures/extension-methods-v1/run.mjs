// Compile and execute every case with one backend adapter.
// usage: node run.mjs <adapter.mjs> [adapter arguments...]
//
// An adapter default-exports `(args) => run`, where `run({ dir, entry, transitive })`
// resolves to one of:
//   { status: 'ran', result: bigint, stdout: string }
//   { status: 'rejected', code: string, artifact: boolean }
//   { status: 'unsupported', reason: string }
//
// Exit 0: every case passed. 1: a case failed. 2: a case was not executed.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [adapterPath, ...args] = process.argv.slice(2);
assert.ok(adapterPath, 'usage: node run.mjs <adapter.mjs> [adapter arguments...]');
const run = await (await import(pathToFileURL(resolve(adapterPath)))).default(args);
const { cases } = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'));

function judge(test, actual) {
  if (actual.status === 'unsupported') return ['not-executed', actual.reason];
  // "Not implemented" is no verdict, unless it is the required diagnostic.
  if (actual.code === 'E_UNSUPPORTED' && test.reject !== 'E_UNSUPPORTED') {
    return ['not-executed', 'rejected as unsupported'];
  }
  if ('result' in test) {
    if (actual.status !== 'ran') return ['fail', `rejected with ${actual.code}`];
    if (actual.result !== BigInt(test.result)) return ['fail', `returned ${actual.result}, expected ${test.result}`];
    const stdout = (test.stdout ?? []).map((line) => `${line}\n`).join('');
    return actual.stdout === stdout ? ['pass'] : ['fail', `printed ${JSON.stringify(actual.stdout)}`];
  }
  if (actual.status !== 'rejected') return ['fail', 'accepted an invalid program'];
  if (actual.artifact) return ['fail', 'left an artifact behind'];
  if (test.reject !== null) {
    return actual.code === test.reject ? ['pass'] : ['fail', `${actual.code}, expected ${test.reject}`];
  }
  return ['pass', actual.code]; // the spec names no code here
}

const outcomes = new Map();
const totals = { pass: 0, fail: 0, 'not-executed': 0 };
for (const test of [...cases].sort((a, b) => ('reject' in a) - ('reject' in b))) {
  const dir = mkdtempSync(join(tmpdir(), 'atto-extension-case-'));
  let verdict;
  try {
    for (const [path, lines] of Object.entries(test.files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), `${lines.join('\n')}\n`);
    }
    // A backend without the feature rejects everything. A rejection counts
    // only when the paired valid program works.
    verdict = test.control && outcomes.get(test.control) !== 'pass'
      ? ['not-executed', `control '${test.control}' did not pass`]
      : judge(test, await run({ dir, entry: 'main.atto', transitive: test.name.startsWith('transitive-') }));
  } catch (error) {
    verdict = ['fail', `adapter error: ${error.message}`];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const [outcome, detail] = verdict;
  outcomes.set(test.name, outcome);
  totals[outcome] += 1;
  console.log(`${outcome.padEnd(12)} ${test.rule.padEnd(3)} ${test.name}${detail ? `: ${detail}` : ''}`);
}
console.log(`extension-methods-v1: ${totals.pass} passed, ${totals.fail} failed, ${totals['not-executed']} not executed`);
process.exitCode = totals.fail ? 1 : totals['not-executed'] ? 2 : 0;
