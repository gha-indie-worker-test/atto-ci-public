import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const p=fileURLToPath(new URL('./scalar-frame-edge-retirement-v1.smt2',import.meta.url));
const r=spawnSync('z3',['-T:60','-smt2',p],{encoding:'utf8',timeout:65000});
assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.equal(r.stderr,'');
assert.deepEqual(r.stdout.trim().split(/\r?\n/),[...Array(8).fill('unsat'),...Array(4).fill('sat')]);
console.log('SCALAR_FRAME_EDGE_RETIREMENT_PASS unsat=8 sat_mutants=4');
