import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../fixtures/nested-match-completion/v1/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
const profiles = ['java-jvm','java-native-image','dotnet-coreclr','dotnet-native-aot','llvm-native-aot','rust','wasm','javascript','forge','cranelift','hdl','self-hosted-atto','realtime'];
const expected = new Map([
 ['nested-cleanup.atto',{kind:'success',stdout:'IJOK42JOK7K3'}],
 ['nested-cooperation.atto',{kind:'success',stdout:'BA21JOKF42|KF3'}],
 ['local-int-join.atto',{kind:'success',stdout:'2122'}],
 ['nested-narrow-reject.atto',{kind:'compile_reject',semantic:'out-of-range or incompatible nested i8 initializer'}],
 ['annotation-widen-reject.atto',{kind:'compile_reject',semantic:'no implicit widening of typed i8 arm to int'}],
 ['missing-arm-reject.atto',{kind:'compile_reject',semantic:'non-exhaustive value match'}]
]);
function validate(m,read,list) {
 assert.equal(m.format,'atto.nested-match-completion.v1-candidate');
 assert.equal(m.status,'AUTHORED_NOT_EXECUTED');
 assert.deepEqual(m.required_backends,profiles);
 assert.equal(m.cases.length,expected.size);
 const paths = m.cases.map(c=>c.path);
 assert.deepEqual([...paths].sort(),[...expected.keys()].sort());
 assert.deepEqual([...list()].sort(),[...expected.keys()].sort());
 for (const c of m.cases) {
  assert.deepEqual(c.expected,expected.get(c.path));
  const data = read(c.path);
  const blob = createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
  assert.equal(c.git_blob_sha1,blob);
 }
}
const read = p=>readFileSync(new URL(p,root));
const list = ()=>readdirSync(root).filter(p=>p.endsWith('.atto'));
test('exact portable source inventory and expected outcomes',()=>validate(manifest,read,list));
test('mutation controls fail closed',()=>{
 for(const change of [
  m=>m.status='PASS',
  m=>m.required_backends.pop(),
  m=>m.cases.pop(),
  m=>m.cases[0].path=m.cases[1].path,
  m=>m.cases[0].expected.stdout='wrong',
  m=>m.cases[0].git_blob_sha1='0'.repeat(40)
 ]) { const m=structuredClone(manifest);change(m);assert.throws(()=>validate(m,read,list)); }
 assert.throws(()=>validate(manifest,p=>Buffer.concat([read(p),Buffer.from(' ')]),list));
 assert.throws(()=>validate(manifest,read,()=>[...list(),'extra.atto']));
});
