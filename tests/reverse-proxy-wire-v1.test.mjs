import {readFileSync} from "node:fs";
function verifyContract(c){
  const expectedBackends=["atto","cranelift","forge","hdl","java","js","llvm","net","realtime","rs","wasm"];
  const expectedGates=["compiled_guest","actual_loopback_origin","binary_response","bounded_admission","bounded_stream","clean_eof","cancel_retirement","stale_lease_rejected","physical_close_before_credit","actual_connection_reuse","shutdown_drain","no_retry_after_commit","explicit_capability"];
  const fail=msg=>{throw Error(msg)};
  const exact=(a,b)=>Array.isArray(a)&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
  const sha=s=>typeof s==="string"&&/^[0-9a-f]{40}$/.test(s)&&!/^[0]+$/.test(s);
  if(c.schema!=="atto.reverse_proxy_wire.v1")fail("schema");
  if(!exact(c.gates,expectedGates))fail("gate inventory");
  if(!Array.isArray(c.backends)||!exact(c.backends.map(b=>b.id),expectedBackends))fail("backend inventory");
  for(const b of c.backends){
    if(!["NOT_EXECUTED","FAILED","UNSUPPORTED","PASSED"].includes(b.status))fail("status");
    if(b.status==="NOT_EXECUTED"){
      if(b.evidence!==null)fail("unexecuted evidence");
      continue;
    }
    const e=b.evidence;
    if(!e||!sha(e.compiler_commit)||!sha(e.guest_tree)||!sha(e.executed_guest_tree)||e.guest_tree!==e.executed_guest_tree||
       !sha(e.compiler_tree)||!sha(e.executed_compiler_tree)||e.compiler_tree!==e.executed_compiler_tree||
       !Number.isInteger(e.executed_steps)||e.executed_steps<=0||
       typeof e.target!=="string"||!e.target.trim()||
       typeof e.log!=="string"||!e.log.trim())fail("execution provenance");
    if(b.status==="UNSUPPORTED"){
      if(e.kind!=="COMPILER_NO_ARTIFACT"||typeof e.diagnostic!=="string"||!e.diagnostic.trim()||e.artifact!==null)fail("unsupported without rejection");
      continue;
    }
    if(e.kind!=="COMPILED_GUEST_WIRE"||!sha(e.artifact)||!Array.isArray(e.gates)||!exact(e.gates.map(g=>g.id),expectedGates)||
       !e.gates.every(g=>["PASS","FAIL"].includes(g.result)))fail("guest evidence");
    const all=e.gates.every(g=>g.result==="PASS");
    if((b.status==="PASSED")!==all)fail("inconsistent guest outcome");
  }
  return true;
}
function selfTest(c,validate){
  const clone=x=>JSON.parse(JSON.stringify(x));
  const sha1="a".repeat(40),sha2="b".repeat(40),sha3="c".repeat(40);
  if(!validate(c))throw Error("baseline");
  const positive=clone(c);
  positive.backends[0]={id:positive.backends[0].id,status:"PASSED",evidence:{kind:"COMPILED_GUEST_WIRE",compiler_commit:sha1,compiler_tree:sha2,executed_compiler_tree:sha2,guest_tree:sha3,executed_guest_tree:sha3,executed_steps:3,target:"synthetic-test-only",log:"synthetic receipt",artifact:"d".repeat(40),gates:positive.gates.map(id=>({id,result:"PASS"}))}};
  validate(positive);
  const mutations=[
    x=>x.backends.pop(),
    x=>x.backends.push(clone(x.backends[0])),
    x=>x.gates.pop(),
    x=>x.backends[0].evidence.executed_steps=0,
    x=>x.backends[0].evidence.executed_guest_tree=sha1,
    x=>x.backends[0].evidence.executed_compiler_tree=sha1,
    x=>x.backends[0].evidence.kind="HOST_ONLY",
    x=>x.backends[0].evidence.gates.pop(),
    x=>x.backends[0].evidence.gates[0].result="FAIL",
    x=>x.backends[0].evidence.artifact=null,
    x=>x.backends[0].status="NOT_EXECUTED",
    x=>x.backends[0].status="UNSUPPORTED",
    x=>x.backends[0].status="FAILED",
    x=>x.backends[0].evidence.compiler_commit="0".repeat(40)
  ];
  let rejected=0;
  for(const mutate of mutations){const x=clone(positive);mutate(x);try{validate(x)}catch(e){rejected++;continue}throw Error("invalid evidence accepted")}
  const failure=clone(positive);failure.backends[0].status="FAILED";failure.backends[0].evidence.gates[0].result="FAIL";validate(failure);
  const unsupported=clone(positive);unsupported.backends[0].status="UNSUPPORTED";Object.assign(unsupported.backends[0].evidence,{kind:"COMPILER_NO_ARTIFACT",diagnostic:"synthetic explicit rejection",artifact:null});validate(unsupported);
  return {backends:c.backends.length,gates:c.gates.length,accepted:4,rejected};
}
const registry=JSON.parse(readFileSync(new URL("../contracts/reverse-proxy-wire-v1.json",import.meta.url),"utf8"));
console.log(JSON.stringify(selfTest(registry,verifyContract)));
