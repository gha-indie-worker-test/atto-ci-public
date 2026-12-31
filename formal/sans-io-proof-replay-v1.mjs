// Strict reference-model replay. Run from any working directory with Z3 on PATH.
// A pass proves only the pinned abstractions, never an Atto guest or runtime.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const repeat = (s, n) => Array(n).fill(s);
const proofs = [
  ['sans-io-framing-inductive-v1.smt2', 'ead2845fb715701b394a64bbeaeafdd33c51f97a', [...repeat('unsat',9), ...repeat('sat',6)]],
  ['sans-io-credit-machine-width-v1.smt2', '82932c88e56820a78f1bcbedc9c837717d08a1e7', [...repeat('unsat',19), ...repeat('sat',7), ...repeat('unsat',2), 'sat']],
  ['sans-io-byte-budget-affine-v1.smt2', 'bae01e972424c47d31fd20af99fc500c022d7da1', [...repeat('unsat',15), ...repeat('sat',8)]],
  ['sans-io-combined-budget-v1.smt2', 'ffa26dc638e8a800874bd12aad6a212fa2f49492', [...repeat('unsat',12), ...repeat('sat',7)]],
];
function blob(buf) {
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}
function verify(result, expected) {
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, expected.join('\n')+'\n');
}
function selfTest() {
  const good={error:undefined,signal:null,status:0,stderr:'',stdout:'unsat\nsat\n'};
  verify(good,['unsat','sat']);
  for(const bad of [
    {stdout:'unsat\nunknown\n'}, {stdout:'unsat\n'}, {stdout:'sat\nunsat\n'},
    {stdout:'unsat\nsat\nsat\n'}, {stdout:'unsat\nsat\n\n'}, {stderr:'warning\n'},
    {status:1}, {signal:'SIGTERM'}, {error:new Error('timeout')},
  ]) assert.throws(()=>verify({...good,...bad},['unsat','sat']));
  assert.equal(blob(Buffer.from('')), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  console.log('SELF_TEST_PASS negative=9');
}
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--self-test') selfTest();
else {
  assert.ok(args.length<=1,'Specify no argument for all proofs, or one exact model filename');
  const selected=args.length?proofs.filter(([name])=>name===args[0]):proofs;
  assert.ok(selected.length,'Unknown proof');
  const opts={encoding:'utf8',timeout:120000,maxBuffer:1024*1024};
  const version=spawnSync('z3',['--version'],opts);
  assert.ifError(version.error);assert.equal(version.status,0);assert.equal(version.signal,null);assert.equal(version.stderr,'');
  assert.ok(version.stdout.trim());console.log(version.stdout.trim());
  for(const [name,expectedBlob,expected] of selected){
    const path=fileURLToPath(new URL(name,import.meta.url));
    const data=readFileSync(path);
    assert.equal(blob(data),expectedBlob,`${name}: blob mismatch`);
    // Feed the checked bytes directly, not a mutable file path.
    verify(spawnSync('z3',['-in','-smt2'],{...opts,input:data}),expected);
    console.log(`${name} ${expectedBlob} PASS checks=${expected.length}`);
  }
  console.log(`ABSTRACT_REFERENCE_ONLY_PASS models=${selected.length}`);
}
