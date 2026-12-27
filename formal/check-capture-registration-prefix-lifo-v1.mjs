import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const r=spawnSync('z3',['-T:60','-smt2',fileURLToPath(new URL('./capture-registration-prefix-lifo-v1.smt2',import.meta.url))],{encoding:'utf8',timeout:65000});
assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.stderr,'');
assert.deepEqual(r.stdout.trim().split(/\r?\n/),[...Array(6).fill('unsat'),...Array(4).fill('sat')]);
console.log('CAPTURE_PREFIX_LIFO_PASS unsat=6 sat_mutants=4');
