import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

function validateRegistry(r){
 const profiles=["java","llvm","net","wasm-independent","rs-native","rs-browser-wasm","js","forge","cranelift","atto-bootstrap","realtime","hdl"];
 if(r.schema!=="atto.nominal.construction.convergence.v1"||r.status!=="TARGET_NOT_EXECUTED")throw Error("invalid registry authority");
 if(Object.keys(r.backend_status).length!==profiles.length||profiles.some(p=>r.backend_status[p]!=="NOT_EXECUTED"))throw Error("unverified backend promotion");
 const ids=new Set(),sources=new Set();let accept=0,reject=0;
 for(const c of r.cases){
  if(!/^[a-z][a-z0-9-]+$/.test(c.id)||ids.has(c.id))throw Error("invalid or duplicate case id");ids.add(c.id);
  if(typeof c.source!=="string"||!c.source.trim()||sources.has(c.source))throw Error("invalid or duplicate source");sources.add(c.source);
  if(c.status!=="NOT_EXECUTED")throw Error("unverified case promotion");
  if(c.expect==="accept"){
    if(typeof c.expected_stdout!=="string"||!c.expected_stdout.endsWith("\n")||c.expected_exit!==0||"no_artifact" in c||"diagnostic_category" in c)throw Error("invalid guest outcome");accept++;
  }else if(c.expect==="reject"){
    if(c.no_artifact!==true||typeof c.diagnostic_category!=="string"||!c.diagnostic_category.trim()||"expected_stdout" in c||"expected_exit" in c)throw Error("invalid rejection outcome");reject++;
  }else throw Error("unknown outcome");
 }
 if(accept<4||reject<13)throw Error("missing positive or negative coverage");
 return {accept,reject,profiles:profiles.length};
}

function mutationControls(r){
 const mutations=[
   x=>x.backend_status.java="PASS",
   x=>x.cases[0].status="PASS",
   x=>x.cases.push({...x.cases[0]}),
   x=>x.cases[0].expected_exit=1,
   x=>x.cases.find(c=>c.expect==="reject").no_artifact=false,
   x=>delete x.backend_status.hdl,
   x=>x.cases.find(c=>c.expect==="reject").diagnostic_category="",
   x=>x.cases[0].source="",
   x=>x.cases[1].source=x.cases[0].source
 ];
 let detected=0;
 for(const mutate of mutations){const x=JSON.parse(JSON.stringify(r));mutate(x);let denied=false;try{validateRegistry(x)}catch{denied=true}if(!denied)throw Error("invalid registry mutation survived");detected++;}
 return detected;
}

const registry = JSON.parse(readFileSync(new URL("../contracts/nominal-construction-convergence-v1.json", import.meta.url), "utf8"));
test("nominal constructor fixture integrity, not guest execution", () => { assert.deepEqual(validateRegistry(registry), {accept:4,reject:13,profiles:12}); });
test("reject false parity promotion and malformed fixture metadata", () => { assert.equal(mutationControls(registry),9); });
