import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read = path => readFileSync(new URL(path, import.meta.url));
const manifestBytes = read('../fixtures/channel-generic-multislot-v1/manifest.json');
const manifest = JSON.parse(manifestBytes);
const receipt = JSON.parse(read('../evidence/channel-generic-multislot-java-20261203.json'));
const sha = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const blob = sha('sha1', Buffer.concat([Buffer.from('blob '+manifestBytes.length+'\0'), manifestBytes]));
function validate(r) {
  assert.equal(r.schema, 'atto.channel.generic-multislot.compiler-receipt.v1');
  assert.equal(r.manifestPath,'fixtures/channel-generic-multislot-v1/manifest.json');
  assert.equal(r.manifestBlob, blob);
  assert.equal(r.backend, 'java-graalvm');
  assert.equal(r.evidenceKind, 'actual-compiler-admission');
  assert.equal(r.sourceRepository, 'atto-lang/atto-source.java');
  assert.equal(r.sourcePR, 2578);
  assert.equal(r.sourceHead, 'bcf3705080e3188b6a0b72c1caa09ad1ece6b997');
  assert.equal(r.sourceTree, 'd16de37d1f02f9374142176e937f0666d9d4ee38');
  assert.deepEqual(r.ci, {"repository":"fiducia-cloud/fiducia-e2e","run":47146649329,"job":144396375961,"executedSteps":6,"conclusion":"success","junit":{"tests":49,"failures":0,"errors":0,"skipped":0}});
  assert.deepEqual(r.scope,{compileOnly:true,guestExecution:false,nativeAot:false,otherBackendClaims:false});
  assert.equal(manifest.evidenceStatus, 'not-executed');
  assert.equal(r.targets.length, manifest.pairs.length*2);
  const seen = new Set();
  for (const row of r.targets) {
    const p = manifest.pairs.find(x=>x.id===row.id);
    assert.ok(p && ['accept','reject'].includes(row.outcome));
    const key = row.id+':'+row.outcome;
    assert.ok(!seen.has(key)); seen.add(key);
    assert.equal(row.sourceSha256, sha('sha256',Buffer.from(p[row.outcome+'Source'],'utf8')));
    assert.equal(row.diagnostic,row.outcome==='accept'?null:p.rejectReason==='numeric-literal-out-of-range'?'ATTO_STRICT_NUMERIC_LITERAL_OUT_OF_RANGE':'ATTO_STRICT_INCOMPATIBLE_EQUALITY_TYPES');
  }
  assert.equal(seen.size, manifest.pairs.length*2);
}
validate(receipt);
const mutations = [
 r=>r.targets.pop(),
 r=>r.targets[0]=r.targets[1],
 r=>r.targets[0].sourceSha256='0'.repeat(64),
 r=>r.targets[1].diagnostic='ATTO_OTHER',
 r=>r.backend='llvm',
 r=>r.scope.nativeAot=true,
 r=>r.scope.guestExecution=true,
 r=>r.ci.junit.skipped=1,
 r=>r.sourceHead='0'.repeat(40),
 r=>r.manifestBlob='0'.repeat(40)
];
for (const mutate of mutations) {const r=structuredClone(receipt);mutate(r);assert.throws(()=>validate(r));}
console.log(JSON.stringify({receiptTargets:receipt.targets.length,javaCompileOnly:receipt.targets.length,otherBackendCellsQualified:0,guestExecuted:0,mutationsRejected:mutations.length}));
