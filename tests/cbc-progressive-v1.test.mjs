import test from 'node:test';
import assert from 'node:assert/strict';
import {targets, compare} from './cbc-progressive-v1.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const rows = targets();
test('paired controls by contract and independent source identities', () => {
  assert.equal(rows.length, 25);
  assert.equal(new Set(rows.map(r => r.request.sha256)).size, rows.length);
  for (const group of new Set(rows.map(r => r.group))) {
    const cases = rows.filter(r => r.group === group);
    assert.ok(cases.some(r => r.observation.kind === 'reject'));
    assert.ok(cases.some(r => r.observation.kind !== 'reject'));
  }
});

test('synthetic observations exercise comparator only', () => {
  for (const row of rows) {
    const expected = {sha256:row.request.sha256, ...row.observation};
    const result = {status:0, stdout:JSON.stringify(expected)};
    assert.equal(compare(row,result), row.request.mode !== 'proposal');
    for (const fault of [{error:new Error()}, {signal:'SIGKILL'}, {status:1}, {stdout:'invalid'}])
      assert.equal(compare(row,{...result,...fault}), false);
    for (const fault of [{phase:'parse'}, {artifact:true}, {sha256:'stale'},
        {diagnostic:'OTHER'}, {kind:'unsupported'}, {value:41}])
      assert.equal(compare(row,{status:0,stdout:JSON.stringify({...expected,...fault})}), false);
  }
});

test('absent adapter reports no execution and failed spawn never matches', () => {
  const path = fileURLToPath(new URL('./cbc-progressive-v1.mjs',import.meta.url));
  for (const arg of [[], [path + '.missing']]) {
    const run = spawnSync(process.execPath,[path,...arg],{encoding:'utf8'});
    assert.equal(run.status,arg.length ? 1 : 0);
    const reports = run.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(reports.length,25);
    for (const r of reports)
      assert.equal(r.status,'NOT_EXECUTED');
  }
});
