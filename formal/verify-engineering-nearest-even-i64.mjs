import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const output=execFileSync('z3',['-smt2',fileURLToPath(new URL('./engineering-nearest-even-i64.smt2',import.meta.url))],{encoding:'utf8',timeout:30000});
assert.deepEqual(output.trim().split(/\r?\n/),Array.from({length:4},()=>['unsat','unsat','unsat','unsat','sat']).flat());
console.log('16 rounding obligations and four SAT controls; exact integer model only');
