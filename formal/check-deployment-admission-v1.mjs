// Solver replay: abstract obligations only, never guest or deployment evidence.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const input=readFileSync(new URL('./deployment-admission-v1.smt2',import.meta.url),'utf8');
const wanted=[...Array(5).fill('unsat'),...Array(5).fill('sat'),'unsat',...Array(5).fill('sat')];
function decode(p) {
  assert.ifError(p.error);
  assert.equal(p.signal,null);
  assert.equal(p.status,0,p.stderr);
  assert.equal(p.stderr,'');
  assert.ok(typeof p.stdout==='string' && p.stdout.endsWith('\n'));
  const rows=p.stdout.slice(0,-1).split('\n');
  assert.equal(rows.length,wanted.length);
  assert.ok(rows.every(x=>x==='sat'||x==='unsat'));
  return rows;
}
function solve(s) { return decode(spawnSync(process.env.Z3 || 'z3',['-in','-smt2'],{input:s,encoding:'utf8',timeout:30000,maxBuffer:1048576})); }
assert.deepEqual(solve(input),wanted);
// Mutate the actual guard definitions; keep the baseline obligations intact.
const mutations=[
 ["independent-room","(define-fun room () Bool (and (<= a (- cap live)) (<= b (- (- cap live) a))))","(define-fun room () Bool (and (<= a (- cap live)) (<= b (- cap live))))",0],
 ["omit-authorization","(define-fun admit () Bool (and authorized compatible (= expected epoch) (< epoch max64) room))","(define-fun admit () Bool (and compatible (= expected epoch) (< epoch max64) room))",2],
 ["omit-compatibility","(define-fun admit () Bool (and authorized compatible (= expected epoch) (< epoch max64) room))","(define-fun admit () Bool (and authorized (= expected epoch) (< epoch max64) room))",2],
 ["omit-epoch","(define-fun admit () Bool (and authorized compatible (= expected epoch) (< epoch max64) room))","(define-fun admit () Bool (and authorized compatible (< epoch max64) room))",2],
 ["omit-exhaustion","(define-fun admit () Bool (and authorized compatible (= expected epoch) (< epoch max64) room))","(define-fun admit () Bool (and authorized compatible (= expected epoch) room))",3],
 ["non-atomic-denial","(define-fun next_live () Int (ite admit (+ live a b) live))","(define-fun next_live () Int (+ live a b))",1]
];
const refine="(define-fun refines () Bool (and (=> require_durable has_durable) (=> require_order has_order)\n                                (=> require_auth has_auth) (=> require_retry has_retry)))";
for(const cap of ["durable","order","auth","retry"]) mutations.push(["omit-"+cap,refine,refine.replace("(=> require_"+cap+" has_"+cap+")","true"),10]);
for(const [name,old,replacement,i] of mutations) {
  assert.equal(input.split(old).length,2,"unique mutation "+name);
  assert.equal(wanted[i],"unsat");
  assert.equal(solve(input.replace(old,replacement))[i],"sat","undetected mutant "+name);
  console.log("DEPLOYMENT_MUTATION_COUNTEREXAMPLE",name,i+1);
}
const good={status:0,signal:null,stderr:'',stdout:wanted.join('\n')+'\n'};
for(const patch of [{status:1},{signal:'SIGTERM'},{error:Error('timeout')},{stderr:'warning'},{stdout:good.stdout.replace('unsat','unknown')},{stdout:good.stdout+'sat\n'},{stdout:good.stdout.trimEnd()}]) assert.throws(()=>decode({...good,...patch}));
console.log(JSON.stringify({scope:'ABSTRACT_SMT_ONLY',obligations:6,nonvacuity:2,negative_controls:8,formula_mutants:10,transcript_controls:7}));
