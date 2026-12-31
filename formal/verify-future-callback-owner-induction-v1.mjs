import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const expected=['induction','unsat','stale ticket stutter','unsat','detach cannot revoke in-flight','unsat','terminal immutable','unsat','only claimed callback drains','unsat','claim reachable','sat','detach reachable','sat','drain reachable','sat','mutant duplicate delivery','sat','mutant detach overwrites claim','sat'];
const output=execFileSync('z3',['formal/future-callback-owner-induction-v1.smt2'],{encoding:'utf8',timeout:30000}).trim().split(/\r?\n/);
assert.deepEqual(output,expected);console.log(output.join('\n'));console.log('FUTURE_CALLBACK_OWNER_INDUCTION_PASS unsat=5 sat=5');
