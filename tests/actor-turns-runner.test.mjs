// Checks the runner itself with stand-in backends. This runs no atto program.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('../fixtures/actor-turns/run.mjs', import.meta.url));
const run = script => spawnSync(process.execPath, [runner, process.execPath, '-e', script], { encoding: 'utf8' });
const good = `const f = process.argv.at(-1);
console.log(f.includes('failed') ? 'sink got 5' : f.includes('await') ? 'total 10\\ntotal 0' : 'paid 1\\npaid 1')`;

test('accepts allowed output', () => assert.equal(run(good).status, 0));
test('rejects a message sent by a failed turn', () => {
  const result = run(good.replace("'sink got 5'", "'sink got 5\\nsink got 5'"));
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL failed-turn-send/);
  assert.match(result.stdout, /ok {3}stale-read-serial/);
});
test('rejects a serial actor that pays twice', () =>
  assert.match(run("console.log('paid 1\\npaid 2')").stdout, /FAIL stale-read-serial/));
test('rejects an await that does not commit', () =>
  assert.match(run(good.replace('total 0', 'total 10')).stdout, /FAIL await-commits/));
test('a backend that prints nothing or does not exist fails', () => {
  assert.equal(run('').status, 1);
  assert.equal(spawnSync(process.execPath, [runner, '/nonexistent']).status, 1);
});
