import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {compareObservation} from "./actor-loan-ticket-observation-v1.mjs";
const bytes=readFileSync(new URL("./actor-loan-ticket-observation-v1.json",import.meta.url),"utf8");
const corpus=JSON.parse(bytes);
const identity={backend:"rs",source_head:"a".repeat(40),source_tree:"b".repeat(40),adapter_sha256:"c".repeat(64),fixture_sha256:createHash("sha256").update(bytes).digest("hex"),artifact_sha256:"d".repeat(64),toolchain:"synthetic-test-only"};
const receipt=()=>({schema:corpus.schema,scope:"UNAUTHENTICATED_OBSERVATIONS_ONLY",identity:structuredClone(identity),cases:structuredClone(corpus.cases)});
test("synthetic match cannot certify a compiler",()=>{
 assert.deepEqual(compareObservation(receipt(),identity,bytes),{status:"ABSTRACT_TRACE_MATCH_ONLY",cases:4,events:42,runtime_execution_authenticated:false,compiler_parity_certified:false});
});
test("every observed event rejects missing, flipped and substituted observations",()=>{
 let count=0;
 for(let i=0;i<corpus.cases.length;i++)for(let j=0;j<corpus.cases[i].events.length;j++){
  for(const mutate of [
   x=>{x.cases[i].events.splice(j,1)},
   x=>{const e=x.cases[i].events[j];e.accepted=!e.accepted},
   x=>{x.cases[i].events[j].state.gen+=1},
   x=>{x.cases[i].events[j].state.writes+=1},
   x=>{x.cases[i].events[j].state.held=[null,null,null]},
   x=>{x.cases[i].events[j].action.op="unknown"},
   x=>{x.cases[i].events[j].status="PASS"},
   x=>{delete x.cases[i].events[j].state.phase},
  ]){
   const x=receipt();mutate(x);assert.throws(()=>compareObservation(x,identity,bytes));count++;
  }
 }
 assert.equal(count,336);
});
test("independent identity, scope and order are mandatory",()=>{
 for(const field of Object.keys(identity)){
  const x=receipt();delete x.identity[field];assert.throws(()=>compareObservation(x,identity,bytes));
  const y=receipt();y.identity[field]="different";assert.throws(()=>compareObservation(y,identity,bytes));
 }
 for(const mutate of [
  x=>{x.scope="PASSED"},
  x=>{x.compiler_parity_certified=true},
  x=>{x.cases.reverse()},
  x=>{x.cases.pop()},
  x=>{x.cases[0].events.reverse()},
  x=>{x.cases[0].events.push(x.cases[0].events[0])},
  x=>{x.identity.source_tree="0".repeat(40)},
  x=>{x.identity.backend="unknown"},
 ]){
  const x=receipt();mutate(x);assert.throws(()=>compareObservation(x,identity,bytes));
 }
});

test("caller cannot redefine or truncate the candidate oracle",()=>{
 const mutations=[
  c=>{for(const x of c.cases)x.events=[]},
  c=>{c.cases[0].events[0].accepted=false},
  c=>{c.cases[0].events[0].state.gen=99},
  c=>{c.cases.reverse()},
  c=>{c.cases[0].name="substituted"},
  c=>{c.extra="PASS"},
  c=>{c.model_blob="a".repeat(40)},
  c=>{c.cases[0].events.pop()},
 ];
 for(const mutate of mutations){
  const other=structuredClone(corpus);mutate(other);
  const altered=JSON.stringify(other,null,2)+"\n";
  const changedIdentity={...identity,fixture_sha256:createHash("sha256").update(altered).digest("hex")};
  const x=receipt();x.cases=other.cases;x.identity=changedIdentity;
  assert.throws(()=>compareObservation(x,changedIdentity,altered));
 }
 const wrong={...identity,fixture_sha256:"e".repeat(64)};
 const x=receipt();x.identity=wrong;
 assert.throws(()=>compareObservation(x,wrong,bytes));
 assert.throws(()=>compareObservation(receipt(),identity,bytes+" "));
 assert.throws(()=>compareObservation(receipt(),identity,corpus));
});
