import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const load = path => JSON.parse(readFileSync(new URL("../contracts/"+path, import.meta.url), "utf8"));
function validateFutureFirstRegistry(reg, historical) {
  const require=(v,m)=>{if(!v)throw Error(m)};
  require(reg.contract==="future-first-select-v1"&&reg.status==="not_executed","unqualified registry");
  const backends=["java","rs","llvm","forge","wasm","net","cranelift","js","atto","hdl","realtime"];
  require(Object.keys(reg.backend_evidence).sort().join(",")===backends.sort().join(","),"backend inventory");
  require(Object.values(reg.backend_evidence).every(v=>v==="not_executed"),"false backend promotion");
  const byId=new Map(reg.cases.map(c=>[c.id,c]));
  require(byId.size===reg.cases.length&&byId.size===12,"duplicate or missing case");
  let positives=0,negatives=0;
  for(const c of reg.cases){
    require(c.source.includes("main()")&&c.source.endsWith("\n"),"incomplete source "+c.id);
    const positive=Object.hasOwn(c.expect,"exit"),negative=Object.hasOwn(c.expect,"reject");
    require(positive!==negative,"ambiguous case "+c.id);
    if(positive){positives++;require(c.expect.exit===42&&!c.paired_control,"invalid positive "+c.id);}
    if(negative){negatives++;const control=byId.get(c.paired_control);require(c.expect.reject.length>0&&control?.expect.exit===42&&control.mode===c.mode&&control.source!==c.source,"invalid control "+c.id);}
  }
  require(positives===4&&negatives===8,"changed case inventory");
  const superseded=historical.cases.filter(c=>c.superseded_by===reg.contract).map(c=>c.id).sort();
  require(superseded.length===6&&superseded.join(",")===[...reg.superseded_dispatch_v1_ids].sort().join(","),"historical conflict");
  require(reg.required_runtime_discriminators.length===10&&new Set(reg.required_runtime_discriminators).size===10,"runtime proof inventory");
  return {positives,negatives,backends:backends.length,superseded:superseded.length};
}
test("Future-first source candidates and historical supersession remain non-promoting", () => {
  const reg=load("future-first-select-v1.json"), historical=load("dispatch-arm-targets-v1.json");
  assert.deepEqual(validateFutureFirstRegistry(reg,historical), {positives:4,negatives:8,backends:11,superseded:6});
  const mutations=[
    ["false-promotion", (a,b)=>a.backend_evidence.java="passed"],
    ["missing-control", (a,b)=>a.cases.find(c=>c.paired_control).paired_control="unknown"],
    ["historical-mismatch", (a,b)=>delete b.cases.find(c=>c.superseded_by).superseded_by],
    ["duplicate-case", (a,b)=>a.cases.push(a.cases[0])],
    ["wrong-mode-control", (a,b)=>a.cases.find(c=>c.paired_control).mode="wrong"],
  ];
  for(const [name,change] of mutations){
    const a=structuredClone(reg), b=structuredClone(historical);
    change(a,b);
    assert.throws(()=>validateFutureFirstRegistry(a,b), name);
  }
});
