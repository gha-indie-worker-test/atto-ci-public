// Host-only fixture inventory and paired-source integrity; no compiler execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const bytes=readFileSync(new URL('../conformance/structural-alias-return-signatures-v1.json',import.meta.url));
const manifest=JSON.parse(bytes);
function checkCorpus(m){
 const require=(v,msg)=>{if(!v)throw Error(msg)};
 require(m.schema==="atto.structural-alias-return-signatures-v1","schema");
 require(m.status==="TARGET_NOT_EXECUTED","status");
 require(m.authority==="https://github.com/atto-lang/atto-spec/issues/327","authority");
 const ids=["suffix","prefix","roundtrip","same-shape","nested","suffix-missing-field","prefix-missing-field","suffix-wrong-type","prefix-wrong-type","suffix-unknown","prefix-unknown","prefix-missing-return","suffix-missing-return","conflicting-annotations","nested-wrong-type","scalar-prefix-control","scalar-suffix-control","comparison-control"];
 const positives=new Set(["suffix","prefix","roundtrip","same-shape","nested","scalar-prefix-control","scalar-suffix-control","comparison-control"]);
 require(Array.isArray(m.vectors)&&m.vectors.length===ids.length,"inventory");
 require(new Set(m.vectors.map(v=>v.id)).size===ids.length,"duplicate id");
 require(new Set(m.vectors.map(v=>v.source)).size===ids.length,"duplicate source");
 for(const id of ids){const v=m.vectors.find(x=>x.id===id);require(v&&v.kind===(positives.has(id)?"accept":"reject"),"kind "+id);require(typeof v.source==="string"&&v.source.includes("fnc main()")&&typeof v.expect==="string"&&v.expect.trim().length>0,"source/expect "+id);}
 const byId=id=>m.vectors.find(v=>v.id===id);
 for(const [s,p,type] of [["suffix","prefix","x"],["suffix-missing-field","prefix-missing-field","x"],["suffix-wrong-type","prefix-wrong-type","x"],["suffix-unknown","prefix-unknown","Missing"],["suffix-missing-return","prefix-missing-return","x"],["scalar-suffix-control","scalar-prefix-control","int"]]){
  const from="fnc <"+type+"> make()",to="fnc make(): "+type;
  require(byId(p).source.split(from).length===2,"prefix anchor "+p);
  require(byId(p).source.replace(from,to)===byId(s).source,"pair mismatch "+s);
 }
 require(byId("conflicting-annotations").source.includes("fnc <x> make(): int"),"conflicting header control");
 require(byId("comparison-control").source.includes("1 < 2"),"comparison control");
 return {cases:ids.length,accept:positives.size,reject:ids.length-positives.size,pairs:6};
}
test('exact original fixture blob',()=>assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'8e20b5d54618ed5e3606462bd566dd22922ab4b5'));
test('target-only inventory and six paired source spellings',()=>assert.deepEqual(checkCorpus(manifest),{cases:18,accept:8,reject:10,pairs:6}));
const mutations=[m=>{m.status="PASS"},
m=>{m.vectors.pop()},
m=>{m.vectors[1].id=m.vectors[0].id},
m=>{m.vectors[1].source=m.vectors[0].source},
m=>{m.vectors[1].kind="reject"},
m=>{m.vectors[1].source=m.vectors[1].source.replace("hello","changed")},
m=>{m.vectors[0].expect=""}];
for(const [i,change] of mutations.entries())test('reject corrupted manifest '+i,()=>{const copy=JSON.parse(JSON.stringify(manifest));change(copy);assert.throws(()=>checkCorpus(copy));});
