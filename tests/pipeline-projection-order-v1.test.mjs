import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function validate(m,blobs){
 const backends=["atto","cranelift","forge","hdl","java","js","llvm","net","realtime","rs","wasm"];
 const expected={"explicit-repeat":{kind:"return",value:42,stdout:"10\n10\n22\n"},"nested-header":{kind:"return",value:42,stdout:""},"flat-shape-reject":{kind:"compile-reject",category:"pattern-shape",positioned:true,noArtifact:true},"nested-duplicate-reject":{kind:"compile-reject",category:"duplicate-binding",positioned:true,noArtifact:true}};
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(m.schemaVersion!==1||m.status!=="TARGET_NOT_CERTIFIED"||!equal(m.backends,backends)||!equal(m.cases.map(c=>c.id).sort(),Object.keys(expected).sort()))throw Error("inventory");
 for(const c of m.cases){if(c.path!=="fixtures/pipeline-projection-order/v1/"+c.id+".atto"||!(/^[a-f0-9]{40}$/).test(c.gitBlob)||c.gitBlob!==blobs[c.path]||!equal(c.expected,expected[c.id])||!equal(Object.keys(c.backendStatus),backends)||!Object.values(c.backendStatus).every(s=>s==="NOT_EXECUTED"))throw Error("case "+c.id);}
 return m.cases.length*m.backends.length;
}
test('exact projection order targets remain unexecuted on all eleven backends',()=>{
 const m=JSON.parse(read('fixtures/pipeline-projection-order/v1/manifest.json'));
 const blobs=Object.fromEntries(m.cases.map(c=>[c.path,hash(read(c.path))]));
 assert.equal(validate(m,blobs),44);
 for(const mutate of [x=>x.cases.pop(),x=>x.cases[0].backendStatus.rs="PASS",x=>x.cases[0].expected.stdout="10\n22\n",x=>x.cases[2].expected.noArtifact=false,x=>x.cases[1].gitBlob="0".repeat(40)]){const x=structuredClone(m);mutate(x);assert.throws(()=>validate(x,blobs));}
});
