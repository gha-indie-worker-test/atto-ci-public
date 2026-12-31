// Runs the Python self-tests under `npm test`, so CI covers them.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('demo runners reject fake guests and compilers',()=>{
  const p = spawnSync('python3',['-B',fileURLToPath(new URL('./test_harness.py',import.meta.url))],{encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  assert.match(p.stderr,/^Ran [1-9]\d* tests/m);
});
