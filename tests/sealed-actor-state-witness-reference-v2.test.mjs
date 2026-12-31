import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
function checkManifest(c){
  const fail=m=>{throw Error(m)};
  if(c.schemaVersion!==2||c.sourceStatus!=="AUTHORED_NOT_EXECUTED")fail("version/status");
  const wanted=["java","llvm","rs","forge","net","wasm","js","cranelift","hdl"];
  if(JSON.stringify(c.compilerTargets)!==JSON.stringify(wanted)||Object.keys(c.backendEvidence).length!==wanted.length)fail("target coverage");
  for(const b of wanted){const e=c.backendEvidence[b];if(!e||Object.keys(e).length!==3||["staticWitness","guest","nativeAot"].some(k=>e[k]!=="NOT_EXECUTED"))fail("false promotion "+b)}
  const required=["exact_sealed_fields","missing_schema","missing_field","wrong_type","wrong_binding","uninitialized","foreign_namespace","foreign_actor","foreign_package","duplicate_requirement","method_state_collision"];
  if(c.cases.length!==required.length||new Set(c.cases.map(x=>x.id)).size!==required.length||!required.every(id=>c.cases.some(x=>x.id===id)))fail("case inventory");
  for(const v of c.cases){
    if(v.expect!==(v.id==="exact_sealed_fields"?"STATIC_WITNESS_ONLY":"REJECT"))fail("case status "+v.id);
    if(!v.reason||!v.sourceUnits||Object.values(v.sourceUnits).some(s=>typeof s!=="string"||!s.endsWith("\n")))fail("source shape "+v.id);
    if(!v.sourceUnits["actor.atto"]||!v.sourceUnits["contract.atto"]||!v.sourceUnits["method.atto"])fail("incomplete source set "+v.id);
    if(v.id==="missing_schema" ? "state.atto" in v.sourceUnits : !v.sourceUnits["state.atto"])fail("schema inventory "+v.id);
    if(v.id==="foreign_package"&&JSON.stringify(v.foreignPackageUnits)!=='["state.atto"]')fail("foreign source set");
  }
  if(c.model.expected.checks!==250000||c.model.expected.accepted+c.model.expected.rejected!==250000||Object.keys(c.model.expected.mutants).length!==8||Object.values(c.model.expected.mutants).some(x=>x<=0))fail("reference receipt");
  return {targets:wanted.length,cases:required.length,positive:1,negative:required.length-1};
}
const c=JSON.parse(fs.readFileSync('contracts/sealed-actor-state-witness-reference-v2.json','utf8'));
const actual=JSON.parse(execFileSync(process.execPath,[c.model.path],{encoding:'utf8',timeout:60000}));
assert.deepEqual(actual,c.model.expected);
console.log(JSON.stringify(checkManifest(c)));
