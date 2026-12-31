import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
const root = new URL('../fixtures/design-pattern-guests-v1/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
const blob = bytes => createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
test('design-pattern inputs pin the exact historically executed browser source blobs', () => {
  assert.equal(manifest.schemaVersion,1);
  assert.deepEqual(manifest.cases.map(c=>c.id),["command","interpreter","function-composition","fold","data-pipeline","regulator","event-sourcing","retry","singleton","adapter","decorator","facade","proxy","chain-of-responsibility","mediator","state","template-method","unfold","memoization","logging-aspect","transaction-aspect","authorization-aspect","spectator","patch","extension","heterarchical-design","caching-aspect","repository","unit-of-work","cqrs","saga","publish-subscribe","producer-consumer","supervision","backpressure","circuit-breaker","prototype","flyweight","iterator","functor","applicative","monad","separate-code-data","schema-as-data","closure","currying","array-of-structs","struct-of-arrays","array-of-struct-of-arrays","builder","memento"]);
  assert.equal(new Set(manifest.cases.map(c=>c.blob)).size,51);
  assert.deepEqual(readdirSync(root).sort(),['manifest.json','historical-execution-index.json',...manifest.cases.map(c=>c.path)].sort());
  assert.match(manifest.source.commit,/^[0-9a-f]{40}$/);
  assert.equal(manifest.source.tree,'d2e72f719bc4fc0916059e41a09ec0153ca7f6a5');
  assert.match(manifest.source.compilerSha256,/^[0-9a-f]{64}$/);
  for (const c of manifest.cases) {
    assert.match(c.id,/^[a-z0-9-]+$/);
    assert.equal(c.path,c.id+'.atto');
    assert.equal(blob(readFileSync(new URL(c.path,root))),c.blob,c.id);
    assert.deepEqual(c.expected,{kind:'value',value:'42',stdout:c.id==='logging-aspect'?'begin\nend\n':''});
    assert.equal(c.status,'NOT_EXECUTED');
  }
});
test('historical browser receipt never certifies a fresh backend or AOT build', () => {
  assert.equal(manifest.status,'CANDIDATE_SOURCE_NOT_EXECUTED');
  assert.deepEqual(Object.keys(manifest.backendResults),['java-graalvm','rs-native','rs-wasm','llvm','wasm','net-nativeaot','forge','cranelift','js','atto','hdl','realtime']);
  for(const value of Object.values(manifest.backendResults)) assert.equal(value,'NOT_EXECUTED');
  assert.match(manifest.source.scope,/does not qualify fresh compiler source trees or native AOT/);
});

test('single-byte source mutations cannot satisfy the historical blob oracle', () => {
  for (const c of manifest.cases) {
    const bytes = readFileSync(new URL(c.path,root));
    assert.notEqual(blob(Buffer.concat([bytes,Buffer.from(' ')])),c.blob);
    assert.notEqual(blob(Buffer.concat([Buffer.from('// changed\n'),bytes])),c.blob);
  }
  assert.equal(manifest.source.workflowRun,46350788077);
  assert.equal(manifest.source.commit,'abc63b78d8a6e2eb0a6fc35acfd5070ed5433f0a');
  assert.equal(manifest.source.compilerSha256,'8511ffb428c21a21b63fec0f091d449b9c4880180e23a7b2978318a5610fc887');
});

test('additional cases are separately bound to the executed intermediate browser head', () => {
  assert.deepEqual(manifest.cases.filter(c=>c.sourceReceipt==='additionalSource').map(c=>c.id),["prototype","flyweight","iterator","functor","applicative","monad","separate-code-data","schema-as-data"]);
  assert.equal(manifest.cases.filter(c=>!c.sourceReceipt).length,36);
  assert.ok(manifest.cases.every(c=>c.sourceReceipt===undefined||c.sourceReceipt==='additionalSource'||c.sourceReceipt==='closureSource'||c.sourceReceipt==='layoutSource'||c.sourceReceipt==='ownershipSource'));
  assert.equal(manifest.additionalSource.commit,'eb6b89d1d8637126e7c5ea6322c900087d64f9a2');
  assert.equal(manifest.additionalSource.tree,'c0b29a1678f4d87199df0672a4c847d81e70d367');
  assert.equal(manifest.additionalSource.workflowRun,46537588661);
  assert.equal(manifest.additionalSource.compilerSha256,manifest.source.compilerSha256);
  assert.match(manifest.additionalSource.scope,/no fresh backend or native AOT qualification/);
});

test('closure pins separately executed browser source and receipt', () => {
  assert.deepEqual(manifest.cases.filter(c=>c.sourceReceipt==='closureSource').map(c=>c.id),['closure']);
  assert.equal(manifest.closureSource.commit,'353b3da152929bf5108697337ee6e8105a5b7242');
  assert.equal(manifest.closureSource.tree,'7c4798d2c6605df69f1bb387f048c35ae3261f0d');
  assert.equal(manifest.closureSource.workflowRun,46539216806);
  assert.equal(manifest.closureSource.compilerSha256,manifest.source.compilerSha256);
  assert.equal(manifest.cases.find(c=>c.id==='closure').blob,'856e8423705e11788fda26011fa02aaf96bde301');
});

test('four layout and partial application sources pin their own historical receipt', () => {
  assert.deepEqual(manifest.cases.filter(c=>c.sourceReceipt==='layoutSource').map(c=>c.id),["currying","array-of-structs","struct-of-arrays","array-of-struct-of-arrays"]);
  assert.equal(manifest.layoutSource.commit,'46c902817b1ec0d8f51a26977f63c76fa22901d2');
  assert.equal(manifest.layoutSource.tree,'680c4811f5b0f5e615bd932f55788ce2908e1316');
  assert.equal(manifest.layoutSource.workflowRun,46541771819);
  assert.equal(manifest.layoutSource.compilerSha256,manifest.source.compilerSha256);
});

test('exclusive loan pattern sources have an independent historical receipt', () => {
  assert.deepEqual(manifest.cases.filter(c=>c.sourceReceipt==='ownershipSource').map(c=>c.id),["builder","memento"]);
  assert.equal(manifest.ownershipSource.commit,'c55f7bf5f525f1a82c6a1e53020bd3592bd3c979');
  assert.equal(manifest.ownershipSource.tree,'e6c74b96d37b2ef391e27286864b561f9470a35f');
  assert.equal(manifest.ownershipSource.workflowRun,46543762173);
  assert.equal(manifest.ownershipSource.compilerSha256,manifest.source.compilerSha256);
});
