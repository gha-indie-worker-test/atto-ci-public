import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./scalar-replacement-epoch-v1.smt2',import.meta.url));
const r=spawnSync('z3',['-T:60','-smt2',path],{encoding:'utf8',timeout:65000});
assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.equal(r.stderr,'');
assert.deepEqual(r.stdout.trim().split(/\r?\n/),[...Array(8).fill('unsat'),...Array(4).fill('sat')]);
console.log('SCALAR_REPLACEMENT_EPOCH_PASS unsat=8 sat_mutants=4');
