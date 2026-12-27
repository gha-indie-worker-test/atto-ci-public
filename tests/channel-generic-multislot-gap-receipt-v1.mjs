import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const bytes=readFileSync(new URL('../fixtures/channel-generic-multislot-v1/manifest.json',import.meta.url));
const m=JSON.parse(bytes);
const r=JSON.parse(readFileSync(new URL('../evidence/channel-generic-multislot-rs-llvm-gaps-20261203.json',import.meta.url)));
const hash=(s)=>createHash('sha256').update(s).digest('hex');
const blob=createHash('sha1').update(Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes])).digest('hex');
function validate(r){
 assert.equal(r.schema,'atto.channel.generic-multislot.gap-audit.v1');
 assert.equal(r.manifestBlob,blob);
 assert.equal(r.conformanceHead,'878f6830aff2cd89627b91ef2ce353c2a327d500');
 assert.equal(r.conformanceTree,'f61357b7943e7643a5d790d71d47a5d992bbee89');
 assert.deepEqual(r.ci,{repository:'voxletra/atto-ci',run:47155484048,conclusion:'success'});
 assert.deepEqual(r.scope,{compileArtifactProbe:true,guestExecution:false,nativeAot:false,negativeWidthSemanticsVerified:false});
 assert.equal(r.wrapper,'\npub fnc main(): int { return compute(); }\n');
 assert.equal(r.backends.length,2);
 const ids=[{"backend":"rs","repository":"atto-lang/atto-source.rs","head":"27bae975a8f8fdb5a3573132a5abcf7f932bfaa8","tree":"c4485a57caaa56580f68c5ce4684be48e9ba0f11","job":144428216952,"executedSteps":8},{"backend":"llvm","repository":"atto-lang/atto-source.llvm","head":"a59b25dfd08420d29321be7fc8d89cbd507f92fc","tree":"97c24c238f19e8cb9bea1fa3bd582726a89f4360","job":144428217298,"executedSteps":8}];
 for(const [i,b] of r.backends.entries()){
  for(const [k,v] of Object.entries(ids[i])) assert.equal(b[k],v);
  assert.equal(b.classification,'unsupported-before-width-admission');
  assert.equal(b.qualifiedParityCells,0);
  assert.equal(b.control.exit,0);assert.equal(b.control.artifact,true);
  assert.equal(b.control.sourceSha256,hash('pub fnc main(): int { return 42; }\n'));
  assert.equal(b.probes.length,20);
  const seen=new Set();
  for(const p of b.probes){
   const pair=m.pairs.find(x=>x.id===p.id);
   assert.ok(pair&&['accept','reject'].includes(p.expected)&&['exact','entry-wrapper'].includes(p.variant));
   const key=[p.id,p.expected,p.variant].join(':');assert.ok(!seen.has(key));seen.add(key);
   const source=pair[p.expected+'Source'];
   assert.equal(p.originalSha256,hash(source));
   assert.equal(p.sourceSha256,hash(source+(p.variant==='exact'?'':r.wrapper)));
   assert.equal(p.backend,b.backend);assert.equal(p.exit,1);assert.equal(p.artifact,false);
   assert.match(p.diagnostic,b.backend==='llvm'?/E_UNSUPPORTED: generic functions is not supported/:/E_(UNSUPPORTED_TYPE|UNSUPPORTED|GENERIC_SCOPE|INFER):/);
  }
  assert.equal(seen.size,20);
 }
}
validate(r);
const mutants=[
 x=>x.backends[0].probes.pop(),x=>x.backends[1].probes[0]=x.backends[1].probes[1],
 x=>x.backends[0].probes[0].sourceSha256='0'.repeat(64),
 x=>x.backends[0].probes[1].variant='exact',
 x=>x.backends[0].probes[0].exit=0,x=>x.backends[1].probes[0].artifact=true,
 x=>x.backends[0].qualifiedParityCells=10,x=>x.scope.negativeWidthSemanticsVerified=true,
 x=>x.scope.nativeAot=true,x=>x.backends[1].control.exit=1
];
for(const f of mutants){const x=structuredClone(r);f(x);assert.throws(()=>validate(x));}
console.log(JSON.stringify({backends:2,exactProbes:20,wrappedProbes:20,positiveControls:2,qualifiedParityCells:0,mutantsRejected:mutants.length}));
