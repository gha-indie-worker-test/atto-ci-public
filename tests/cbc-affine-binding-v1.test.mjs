import test from 'node:test';
import assert from 'node:assert/strict';
import { bindingDigest, verifyEnvelope } from '../formal/cbc-affine-binding-v1.mjs';
const h = c => c.repeat(64);
const vc={version:1,theory:'affine-int-ge0',id:'CBC.withdraw.lower',variables:['b','a'],assumptions:[['0','1','0'],['0','0','1'],['0','1','-1']],goal:['0','1','-1']};
const context={semantic:h('a'),compiler:h('b'),checker:h('c'),target:'java-jvm',dependencies:[['callee',h('d')],['types',h('e')]]};
const cert={kind:'combination',witness:['0','0'],weights:['0','0','1']};
const raw=(v=vc,c=context,e=cert)=>Buffer.from(JSON.stringify({version:1,binding:bindingDigest(v,c),evidence:e}));
const check=(r,v=vc,c=context)=>verifyEnvelope(r,v,c).status;
test('valid proof, checked counterexample, unknown and forged certificate',()=>{
  assert.equal(check(raw()),'PROVEN');
  const weak={...vc,assumptions:vc.assumptions.slice(0,2)};
  assert.equal(check(raw(weak,context,{kind:'counterexample',point:['0','1']}),weak),'DISPROVED');
  assert.equal(check(raw(vc,context,null)),'UNKNOWN');
  assert.equal(check(raw(vc,context,{...cert,weights:['0','0','0']})),'INVALID');
  assert.equal(check(raw(vc,context,{...cert,weights:['0','0','-1']})),'INVALID');
});
test('eight context and VC changes cannot reuse old evidence',()=>{
  const r=raw();
  for(const c of [{...context,semantic:h('f')},{...context,compiler:h('f')},{...context,checker:h('f')},{...context,target:'llvm-native'},{...context,dependencies:[['callee',h('f')],['types',h('e')]]},{...context,dependencies:[]}]) assert.equal(check(r,vc,c),'INVALID');
  for(const v of [{...vc,id:'CBC.other'},{...vc,goal:['1','1','-1']}]) assert.equal(check(r,v),'INVALID');
  assert.equal(bindingDigest({...vc}, {...context}),bindingDigest(vc,context));
});
test('transport rejects duplicate keys, noncanonical encoding and malformed bytes',()=>{
  const r=raw();const s=r.toString();
  for(const bad of [Buffer.from(s.replace('"version":1','"version":1,"version":1')),Buffer.from(s.replace('"kind":','"kind":"combination","kind":')),Buffer.from(s+'\n'),Buffer.concat([Buffer.from([239,187,191]),r]),Buffer.from([255]),Buffer.from('['.repeat(5000)),Buffer.alloc(65537),Buffer.from(s.replace('"version":1','"version":1.0')),Buffer.from(s.replace('"version":1','"version":1,"status":"PROVEN"'))]) assert.equal(check(bad),'INVALID');
  assert.equal(check(s),'INVALID');
});
test('dependency ordering, duplicate IDs and untrusted shape fail closed',()=>{
  for(const dependencies of [[...context.dependencies].reverse(),[context.dependencies[0],context.dependencies[0]],Array(129).fill(context.dependencies[0]),[['callee','bad']],[['callee\n',h('d')]]]) assert.equal(check(raw(),vc,{...context,dependencies}),'INVALID');
});
