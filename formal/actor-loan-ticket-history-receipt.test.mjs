import {checkReceipt} from "./actor-loan-ticket-history-receipt.mjs";
const identity={backend:"net",head:"1".repeat(40),tree:"2".repeat(40),adapterSha256:"3".repeat(64)};
const caseNames=["duplicate-peer","duplicate-read","peer-read"];
let accepted=0,rejected=0,negatives=0;
function mustReject(raw,expected=identity,expectedCase="duplicate-peer"){
 let denied=false;try{checkReceipt(raw,expected,expectedCase);}catch{denied=true;}
 if(!denied)throw Error("accepted invalid receipt");negatives++;
}
function checkGenerated(ops,final,names,valid){
 const events=ops.flatMap((o,id)=>[[o.start,{id,kind:"invoke",op:o.op}],[o.end,{id,kind:"return",result:o.result}]]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
 const name=caseNames[scenarios.findIndex(x=>JSON.stringify(x)===JSON.stringify(names))];
 const d={version:1,scope:"UNAUTHENTICATED_OBSERVATIONS_ONLY",identity,case:name,events,final};
 let result;try{result=checkReceipt(JSON.stringify(d),identity,name);}catch{}
 if(Boolean(result)!==valid)throw Error("receipt/oracle disagreement "+JSON.stringify(d));
 if(result){
  if(result.runtime_execution_authenticated!==false||result.compiler_parity_certified!==false)throw Error("promotion");
  accepted++;
 }else rejected++;
}
// Exhaustive small concurrent-history oracle; abstract host model only.
// Initially two physically scrubbed reservations A=2 and B=3, process=5.
// Each operation has invocation, one internal action, and response.
const scenarios=[["A","A","B"],["A","A","read"],["A","B","read"]];
const initial=()=>({a:2,b:3,p:5,doneA:false,doneB:false});
const snap=s=>[s.a,s.b,s.p].join(",");
function spec(s,op){
 if(op==="read")return snap(s);
 const flag=op==="A"?"doneA":"doneB",key=op.toLowerCase(),cost=op==="A"?2:3;
 if(s[flag])return false;
 s[flag]=true;s[key]-=cost;s.p-=cost;return true;
}
function equal(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function linearizable(ops,final){
 function visit(s,remaining){
  if(!remaining.length)return equal(s,final);
  for(const i of remaining){
   const x=ops[i];
   if(remaining.some(j=>j!==i&&ops[j].end<x.start))continue;
   const n={...s};
   if(spec(n,x.op)!==x.result)continue;
   if(visit(n,remaining.filter(j=>j!==i)))return true;
  }
  return false;
 }
 return visit(initial(),ops.map((_,i)=>i));
}
function run(names,mode){
 let histories=0,invalid=0,witness=null;
 function explore(s,ops,trace){
  if(ops.every(x=>x.phase===3)){
   histories++;
   checkGenerated(ops,s,names,linearizable(ops,s));
   if(!linearizable(ops,s)){
    invalid++;if(!witness)witness={trace,ops,final:s};
   }
   return;
  }
  for(let i=0;i<ops.length;i++){
   const x=ops[i];if(x.phase===3)continue;
   const n={...s},next=ops.map(y=>({...y})),q=next[i];
   const t=trace.length;
   if(x.phase===0)q.start=t;
   else if(x.phase===1){
    if(mode==="check-then-refund"&&x.op!=="read"){
     q.result=!n[x.op==="A"?"doneA":"doneB"];
    }else if(mode==="torn-ledger"&&x.op!=="read"){
     const flag=x.op==="A"?"doneA":"doneB";
     q.result=!n[flag];
     if(q.result){n[flag]=true;n[x.op.toLowerCase()]-=x.op==="A"?2:3;}
    }else if(mode==="wrong-owner"&&x.op==="A")q.result=spec(n,"B");
    else q.result=spec(n,x.op);
   }else{
    if(mode==="check-then-refund"&&x.op!=="read"&&q.result){
     n[x.op==="A"?"doneA":"doneB"]=true;
     n[x.op.toLowerCase()]-=x.op==="A"?2:3;n.p-=x.op==="A"?2:3;
    }
    if(mode==="torn-ledger"&&x.op!=="read"&&q.result)n.p-=x.op==="A"?2:3;
    q.end=t;
   }
   q.phase++;
   explore(n,next,[...trace,[i,x.op,x.phase]]);
  }
 }
 explore(initial(),names.map(op=>({op,phase:0})),[]);
 return {histories,invalid,witness};
}

for(const mode of ["atomic","check-then-refund","torn-ledger","wrong-owner"])for(const names of scenarios)run(names,mode);
if(accepted!==11616||rejected!==8544)throw Error("unexpected oracle counts "+accepted+"/"+rejected);
const baseline={version:1,scope:"UNAUTHENTICATED_OBSERVATIONS_ONLY",identity,case:"duplicate-peer",events:[
{id:0,kind:"invoke",op:"A"},{id:0,kind:"return",result:true},
{id:1,kind:"invoke",op:"A"},{id:1,kind:"return",result:false},
{id:2,kind:"invoke",op:"B"},{id:2,kind:"return",result:true}],final:{a:0,b:0,p:0,doneA:true,doneB:true}};
checkReceipt(JSON.stringify(baseline),identity,"duplicate-peer");
for(const mutation of [
 d=>d.version=2,d=>d.scope="VERIFIED",d=>d.identity={...identity,head:"4".repeat(40)},d=>d.case="__proto__",
 d=>d.events.pop(),d=>d.events.push(d.events[0]),d=>d.events[0].id=1,d=>d.events[0].op="B",
 d=>d.events[0].extra=true,d=>d.events[1].result="true",d=>d.events[3].result=true,
 d=>d.events[0].kind="return",d=>d.events[5].id=1,d=>d.final.p=1,d=>d.final.doneA=false,
 d=>d.final.extra=1,d=>d.extra=1
]){
 const d=JSON.parse(JSON.stringify(baseline));mutation(d);mustReject(JSON.stringify(d));
}
const raw=JSON.stringify(baseline);
for(const altered of [" "+raw,raw+"\n",raw.replace('"version":1','"version":0,"version":1'),raw.replace('"version":1','"version":1.0')," ".repeat(8193),null])mustReject(altered);
mustReject(raw,{...identity,tree:"4".repeat(40)});
mustReject(raw,{...identity,adapterSha256:"0".repeat(64)});
mustReject(raw,identity,"peer-read");
console.log(JSON.stringify({accepted,rejected,negatives,scope:"UNAUTHENTICATED_OBSERVATIONS_ONLY"}));
