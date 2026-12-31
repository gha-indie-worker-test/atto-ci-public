import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const result=execFileSync('z3',['-smt2',fileURLToPath(new URL('./engineering-rounding-general.smt2',import.meta.url))],{encoding:'utf8',timeout:30000});
assert.deepEqual(result.trim().split(/\r?\n/),['unsat','unsat','unsat','unsat','unsat','unsat','sat','sat','unsat','sat','unsat','sat']);
console.log('8 general rounding and limb-bound obligations, 4 SAT controls; reference model only');
