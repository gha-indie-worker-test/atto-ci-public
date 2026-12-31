import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const proof = fileURLToPath(new URL('./algebra.smt2', import.meta.url));
const expected = [
  ['01-cancellation UNSAT','unsat'],
  ['02-associativity UNSAT','unsat'],
  ['03-commutativity UNSAT','unsat'],
  ['04-division-order UNSAT','unsat'],
  ['05-vector-equality UNSAT','unsat'],
  ['06-positive-exponent-limit UNSAT','unsat'],
  ['07-negative-exponent-limit UNSAT','unsat'],
  ['08-final-vector-only-is-insufficient SAT','sat'],
  ['09-exact-scale-roundtrip UNSAT','unsat'],
  ['10-truncating-conversion-is-insufficient SAT','sat'],
  ['11-upscale-overflow SAT','sat'],
  ['12-upscale-zero UNSAT','unsat'],
  ['13-factor-boundary UNSAT','unsat'],
  ['14-guarded-roundtrip UNSAT','unsat']
].flat();
const bytes=readFileSync(proof);
const digest=createHash('sha256').update(bytes).digest('hex');
assert.equal(digest,'26672f83fafdb65d07d7cb0dae8d280c570ed78eb2a0367f9fc99ccad48e4b07','reviewed SMT input identity');
// Missing solver, nonzero exit, timeout, unknown, extra/missing/reordered results all fail.
const output=execFileSync('z3',['-smt2',proof],{encoding:'utf8',timeout:30000,maxBuffer:65536});
assert.deepEqual(output.trim().split(/\r?\n/),expected);
console.log(JSON.stringify({scope:'REFERENCE_ALGEBRA_ONLY',obligations:14,unsat:11,sat:3,proof_sha256:digest,backend_qualification:'NOT_PROVEN'}));
