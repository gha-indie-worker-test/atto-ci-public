import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir=new URL('../fixtures/structured-diagnostics-v1/',import.meta.url);
const m=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
test('paired diagnostic fixtures have pinned exact bytes and no execution credit',()=>{
  assert.equal(m.schema,'atto.structured-diagnostic-fixtures.v1');
  assert.equal(m.status,'NOT_EXECUTED');
  assert.deepEqual(m.backends,['java','rs','llvm','net','cranelift','wasm','js','forge','wasmtime']);
  assert.equal(m.cases.length,2);
  const [positive,negative]=m.cases;
  assert.equal(positive.file,'valid.atto');
  assert.equal(negative.file,'unresolved.atto');
  const load=c=>{
    const b=readFileSync(new URL(c.file,dir));
    assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),c.blob);
    return b;
  };
  const a=load(positive),b=load(negative);
  assert.equal(positive.expect,'accept');
  assert.equal(positive.returnValue,42);
  assert.equal(negative.expect,'reject');
  assert.equal(negative.code,'ATTO-E-NAME-UNRESOLVED');
  assert.equal(b.subarray(negative.startByte,negative.endByte).toString('utf8'),negative.subject);
  assert.equal(Buffer.concat([b.subarray(0,negative.startByte),Buffer.from('42'),b.subarray(negative.endByte)]).compare(a),0);
});
