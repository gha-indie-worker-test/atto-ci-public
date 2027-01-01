import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read = p => readFileSync(new URL('../../'+p,import.meta.url));
const m=JSON.parse(read('comparisons/parity-candidates.json'));
const html=read('comparisons/index.html').toString();
const profile=JSON.parse(read('play/example-backend-profile.json'));
// Preserve the immutable profile bound to the historical corpus commit.
const historicalProfileBytes=read('.github/fixtures/comparator-profile-d22099e2868c.json');
const historicalProfile=JSON.parse(historicalProfileBytes);
const receipt=JSON.parse(read('play/public/atto_compiler.receipt.json'));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const names=['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm'];
const sha=/^[0-9a-f]{40}$/;
function verify(x){
  assert.equal(x.schema,'atto.comparator.parity-candidates.v1');
  assert.equal(x.source.repository,'atto-lang/atto-lang.github.io');
  assert.match(x.source.commit,sha);assert.match(x.source.tree,sha);
  assert.equal(x.source.commit,'155507f6b9a2132c4fcf8a25d9950ee59ec8e6f5');
  assert.equal(x.source.tree,'eb62950ab08a517b1a1fa58706e2abeadbe24f75');
  assert.equal(x.source.profile_blob,'89e828bef7a62bc98202ecd8109165d2fe8c399e');
  assert.equal(x.source.profile_blob,blob(read('play/example-backend-profile.json')));
  assert.equal(blob(historicalProfileBytes),'6b46b728aca62a0ba882c2f89b4545886b384141');
  const prior = historicalProfile.preview.filter(p=>p.expect==='exec');
  const live = profile.preview.filter(p=>p.expect==='exec');
  assert.equal(live.length,64);
  assert.deepEqual(live.filter(p=>prior.some(old=>old.name===p.name)),prior,
    'preserve every historical executable oracle when extending the corpus');
  assert.deepEqual(x.browser_compiler,{source_head:receipt.source_head,source_tree:receipt.source_tree,compiler_sha256:receipt.compiler_sha256,target:receipt.target});
  assert.deepEqual(x.backends.map(b=>b.id).sort(),names);
  for(const b of x.backends){assert.equal(b.repository,b.id==='wasm'?'atto-lang/atto-runtime.wasm':'atto-lang/atto-source.'+b.id);assert.match(b.commit,sha);assert.match(b.tree,sha);assert.equal(b.observation,'NOT_VERIFIED_FOR_CORPUS');assert.ok(b.profile&&b.requirement);}
  const expected=profile.preview.filter(p=>p.expect==='exec');
  assert.deepEqual(x.cases.map(c=>c.name),expected.map(p=>p.name));
  for(const [i,c] of x.cases.entries()){assert.equal(c.path,'play/examples/preview/'+c.name+'.atto');
    const live=read(c.path);
    if(c.name==='boolean-operators'){
      // Preserve the historical source pin and allow only the reviewed comment correction.
      const original=read('.github/fixtures/comparator-boolean-d22099e2868c.atto');
      assert.equal(blob(original),'2cfde7a4413bb576e2f60f1552a1c3b6623e2af2');
      assert.equal(live.toString(),original.toString().replace(
        '// The ^^ token remains reserved by Atto; use Xor(a,b) for executable XOR.',
        '// Integer ^^ is bitwise XOR in the target contract. Use Xor(a,b) for bool.'));
    }
    assert.equal(c.blob,blob(live));
    assert.equal(c.return,expected[i].return);assert.equal(c.stdout,expected[i].stdout);}
}
test('parity corpus pins exact positive source blobs and all eleven backend identities without certifying execution',()=>verify(m));
test('reject missing/duplicate backends, changed source, wrong stdout and fabricated parity',()=>{
  const mutate=[x=>x.backends.pop(),x=>x.backends[0].id=x.backends[1].id,x=>x.backends[0].observation='PASS',x=>x.cases[0].blob='0'.repeat(40),x=>x.cases[0].stdout+=' ',x=>x.cases[0].return='42',x=>x.cases.pop(),x=>x.browser_compiler.source_head='0'.repeat(40),x=>x.source.profile_blob='0'.repeat(40),x=>x.source.commit='0'.repeat(40),x=>x.source.tree='0'.repeat(40)];
  for(const fn of mutate){const x=structuredClone(m);fn(x);assert.throws(()=>verify(x));}
});
test('rendered matrix has all profiles and exact candidate links, never reports a backend pass',()=>{
  const rows=[...html.matchAll(/<tr data-backend="([^"]+)">([\s\S]*?)<\/tr>/g)];
  assert.deepEqual(rows.map(r=>r[1]).sort(),names);
  for(const [,id,row] of rows){const b=m.backends.find(x=>x.id===id);assert.ok(row.includes('/tree/'+b.commit));assert.ok(row.includes('data-parity="NOT_VERIFIED_FOR_CORPUS"'));}
  const fixtures=[...html.matchAll(/<tr data-fixture="([^"]+)">([\s\S]*?)<\/tr>/g)];
  assert.deepEqual(fixtures.map(r=>r[1]),m.cases.map(c=>c.name));
  assert.ok(html.includes('View all '+m.cases.length+' admitted browser candidate sources and exact oracles'));
  assert.ok(html.includes('/blob/'+m.source.commit+'/play/example-backend-profile.json'));
  for(const [,id,row] of fixtures){const c=m.cases.find(x=>x.name===id);assert.ok(row.includes('/blob/'+m.source.commit+'/'+c.path));assert.ok(row.includes(c.blob.slice(0,12)));assert.ok(row.includes('preview/'+id+'&amp;run=1'));}
});
