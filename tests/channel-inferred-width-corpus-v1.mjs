import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const bytes=readFileSync(new URL('../fixtures/channel-inferred-width-v1/manifest.json',import.meta.url));
assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'97bba0e12301c1bec1fa3770f3d37dc256019817');
const m=JSON.parse(bytes);
assert.equal(m.schema,'atto.channel.inferred-width-pairs.v1');
assert.equal(m.evidenceStatus,'not-executed');
assert.deepEqual(m.backends,['java-graalvm','llvm','net','rs','wasm','js','forge','cranelift','atto','hdl','realtime']);
const inventory=['inferred-alias-write','inferred-factory-write','inferred-alias-retag','parameter-boundary','return-boundary','two-hop-select-write'];
function validate(x){
  assert.deepEqual(x.pairs.map(p=>p.id),inventory);
  for(const p of x.pairs){
    assert.ok(p.template.includes('@'));
    assert.notEqual(p.acceptSubstitution,p.rejectSubstitution);
    assert.equal(p.acceptSource,p.template.replaceAll('@',p.acceptSubstitution));
    assert.equal(p.rejectSource,p.template.replaceAll('@',p.rejectSubstitution));
    assert.notEqual(p.acceptSource,p.rejectSource);
    assert.deepEqual(Object.keys(p.evidence),x.backends);
    assert.ok(Object.values(p.evidence).every(v=>v==='not-executed'));
    if(p.rejectReason==='numeric-literal-out-of-range'){
      const a=Number(p.acceptSubstitution),b=Number(p.rejectSubstitution);
      assert.ok(Number.isInteger(a)&&a>=-128&&a<=127);
      assert.ok(Number.isInteger(b)&&(b< -128||b>127));
    }else{
      assert.equal(p.rejectReason,'incompatible-numeric-width');
      assert.equal(p.acceptSubstitution,'i8');
      assert.equal(p.rejectSubstitution,'int');
    }
  }
}
validate(m);
for(const mutate of [
  x=>x.pairs.pop(),
  x=>x.pairs[0].rejectSource=x.pairs[0].acceptSource,
  x=>x.pairs[0].evidence.llvm='passed',
  x=>delete x.pairs[0].evidence.wasm,
  x=>{x.pairs[0].rejectSubstitution='126';x.pairs[0].rejectSource=x.pairs[0].template.replaceAll('@','126');}
]){
  const x=structuredClone(m);mutate(x);assert.throws(()=>validate(x));
}
console.log('CHANNEL_WIDTH_CORPUS_PASS pairs=6 source_targets=12 backend_cells=132 mutation_controls=5 compiler_executed=0');
