import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const proof=fileURLToPath(new URL('./result-i64-tagged-projection-v1.smt2',import.meta.url));
const status=execFileSync('z3',['-smt2',proof],{encoding:'utf8',timeout:30000}).trim().split(/\r?\n/);
assert.deepEqual(status,[...Array(10).fill('unsat'),...Array(5).fill('sat')]);
// Independent finite representation replay: all tags and all 8-bit payloads.
// The production-width SMT checks above are not bounded to eight bits.
const make=(ok,v)=>((ok?256:0)|v);
const readTag=r=>Boolean(r&256);
const readValue=r=>r&255;
const unwrap=(r,f)=>readTag(r)?readValue(r):f;
const choose=(r,s)=>readTag(r)?r:s;
const option=r=>readTag(r)?make(true,readValue(r)):make(false,0);
const distinct=new Set();
let projections=0,choices=0,mutants={tagDrop:0,stolenBit:0,unguarded:0,invertedOr:0,leakedNone:0};
for(const ok of [false,true]) for(let v=0;v<256;v++){
  const r=make(ok,v);
  assert.equal(readTag(r),ok);assert.equal(readValue(r),v);distinct.add(r);
  assert.equal(option(r),ok?r:0);
  if(readValue(r)===readValue(make(!ok,v)))mutants.tagDrop++;
  if(((ok?128:0)|(v&127))===((ok?128:0)|((v^128)&127)))mutants.stolenBit++;
  if(!ok&&make(false,v)!==option(r))mutants.leakedNone++;
  for(let f=0;f<256;f++){
    const expect=ok?v:f;assert.equal(unwrap(r,f),expect);projections++;
    if(readValue(r)!==expect)mutants.unguarded++;
  }
  for(const otherOk of [false,true]) for(let other=0;other<256;other++){
    const s=make(otherOk,other),expect=ok?r:s;
    assert.equal(choose(r,s),expect);choices++;
    if((ok?s:r)!==expect)mutants.invertedOr++;
  }
}
assert.equal(distinct.size,512);assert.equal(projections,131072);assert.equal(choices,262144);
assert.ok(Object.values(mutants).every(v=>v>0));
console.log('RESULT_I64_TAGGED_REFERENCE_PASS '+JSON.stringify({obligations:10,controls:5,finiteCodes:distinct.size,projections,choices,mutants,scope:'ABSTRACT_TAG_PAYLOAD_ONLY'}));
