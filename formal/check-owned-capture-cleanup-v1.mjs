import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const model=fileURLToPath(new URL('./owned-capture-cleanup-v1.smt2',import.meta.url));
const r=spawnSync('z3',['-T:60','-smt2',model],{encoding:'utf8',timeout:65000});
assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.equal(r.stderr,'');
assert.deepEqual(r.stdout.trim().split(/\r?\n/),['unsat','unsat','unsat','unsat','unsat','unsat','sat','sat','sat','sat']);
console.log('OWNED_CAPTURE_CLEANUP_PASS unsat=6 sat_mutants=4');
