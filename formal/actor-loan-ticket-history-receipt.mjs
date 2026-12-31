// Strict observation admission, not authenticated execution evidence.
const cases=Object.freeze({"duplicate-peer":["A","A","B"],"duplicate-read":["A","A","read"],"peer-read":["A","B","read"]});
const backends=new Set(["java","llvm","rs","net","forge","wasm","js","cranelift","hdl"]);
const exact=(o,keys)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const hex=(s,n)=>typeof s==="string"&&s.length===n&&/^[0-9a-f]+$/.test(s)&&!/^0+$/.test(s);
function deny(msg){throw new Error("receipt: "+msg);}
function validateIdentity(o){
 if(!exact(o,["backend","head","tree","adapterSha256"])||!backends.has(o.backend)||!hex(o.head,40)||!hex(o.tree,40)||!hex(o.adapterSha256,64))deny("identity");
}
function validateState(o){
 if(!exact(o,["a","b","p","doneA","doneB"])||typeof o.doneA!=="boolean"||typeof o.doneB!=="boolean"||
 ![o.a,o.b,o.p].every(Number.isSafeInteger)||o.a!==(o.doneA?0:2)||o.b!==(o.doneB?0:3)||o.p!==o.a+o.b)deny("ledger");
 return (o.doneA?1:0)|(o.doneB?2:0);
}
const snapshot=mask=>[(mask&1)?0:2,(mask&2)?0:3,((mask&1)?0:2)+((mask&2)?0:3)].join(",");
export function checkReceipt(raw,expectedIdentity,expectedCase){
 validateIdentity(expectedIdentity);
 if(typeof raw!=="string"||raw.length>8192)deny("bounded canonical JSON required");
 let d;try{d=JSON.parse(raw);}catch{deny("invalid JSON");}
 if(JSON.stringify(d)!==raw)deny("noncanonical JSON");
 if(!exact(d,["version","scope","identity","case","events","final"])||d.version!==1||d.scope!=="UNAUTHENTICATED_OBSERVATIONS_ONLY"||!Object.hasOwn(cases,d.case)||d.case!==expectedCase)deny("envelope");
 validateIdentity(d.identity);
 for(const k of Object.keys(expectedIdentity))if(d.identity[k]!==expectedIdentity[k])deny("identity mismatch");
 const names=cases[d.case],ops=names.map(op=>({op,start:-1,end:-1}));
 if(!Array.isArray(d.events)||d.events.length!==2*names.length)deny("event count");
 for(const [at,e] of d.events.entries()){
  if(!e||!Number.isInteger(e.id)||e.id<0||e.id>=ops.length)deny("event id");
  const o=ops[e.id];
  if(e.kind==="invoke"){
   if(!exact(e,["id","kind","op"])||e.op!==o.op||o.start!==-1)deny("invocation");
   o.start=at;
  }else if(e.kind==="return"){
   if(!exact(e,["id","kind","result"])||o.start<0||o.end!==-1)deny("response");
   if(o.op==="read"?typeof e.result!=="string"||!["2,3,5","0,3,3","2,0,2","0,0,0"].includes(e.result):typeof e.result!=="boolean")deny("result type");
   o.end=at;o.result=e.result;
  }else deny("event kind");
 }
 if(ops.some(o=>o.start<0||o.end<0))deny("incomplete");
 const final=validateState(d.final);
 function visit(mask,remaining){
  if(!remaining)return mask===final;
  for(let i=0;i<ops.length;i++){
   const bit=1<<i,o=ops[i];if(!(remaining&bit))continue;
   if(ops.some((x,j)=>j!==i&&(remaining&(1<<j))&&x.end<o.start))continue;
   const owner=o.op==="A"?1:2;
   if(o.op==="read"){
    if(o.result===snapshot(mask)&&visit(mask,remaining^bit))return true;
   }else if(o.result===!(mask&owner)&&visit(mask|owner,remaining^bit))return true;
  }
  return false;
 }
 if(!visit(0,(1<<ops.length)-1))deny("not linearizable");
 return {scope:"ABSTRACT_HISTORY_MATCH_ONLY",runtime_execution_authenticated:false,compiler_parity_certified:false};
}
