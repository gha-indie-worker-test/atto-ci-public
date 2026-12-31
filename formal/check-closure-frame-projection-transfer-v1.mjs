import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./closure-frame-projection-transfer-v1.smt2',import.meta.url));
const r=spawnSync('z3',['-T:60','-smt2',path],{encoding:'utf8',timeout:65000});
assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.equal(r.stderr,'');
assert.deepEqual(r.stdout.trim().split(/\r?\n/),[...Array(7).fill('unsat'),...Array(4).fill('sat')]);
console.log('CLOSURE_PROJECTION_TRANSFER_PASS unsat=7 sat_mutants=4');
