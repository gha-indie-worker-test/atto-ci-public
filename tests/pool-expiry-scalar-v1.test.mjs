import {readFileSync} from "node:fs";
function oracle(a){
  const [now,opened,idle,age,limit]=a;
  if(a.some(x=>!Number.isInteger(x)||x<0||x>32767)||age===0||limit===0||opened>idle||idle>now)return 3;
  if(now>=opened+age)return 1;
  if(now>=idle+limit)return 2;
  return 0;
}
function validate(v,oracle){
  if(v.schema!=="atto.pool-expiry-scalar.v1"||v.scope!=="SCALAR_TARGET_NOT_EXECUTED"||v.cases.length<20)throw Error("registry");
  const seen=new Set(),coverage=new Set();
  for(const c of v.cases){
    if(!Array.isArray(c.args)||c.args.length!==5||c.args.some(x=>!Number.isInteger(x)||x< -32768||x>32767))throw Error("domain");
    const k=JSON.stringify(c.args);if(seen.has(k))throw Error("duplicate");seen.add(k);
    if(c.expected!==oracle(c.args))throw Error("expected mismatch");coverage.add(c.expected);
  }
  if(coverage.size!==4)throw Error("coverage");
  return true;
}
const v=JSON.parse(readFileSync(new URL("../contracts/pool-expiry-scalar-v1.json",import.meta.url),"utf8"));
validate(v,oracle);
let rejected=0;
for(let i=0;i<v.cases.length;i++){const n=JSON.parse(JSON.stringify(v));n.cases[i].expected=(n.cases[i].expected+1)%4;try{validate(n,oracle)}catch{rejected++;continue}throw Error("mutant accepted")}
console.log(JSON.stringify({cases:v.cases.length,wrongExpectedRejected:rejected}));
