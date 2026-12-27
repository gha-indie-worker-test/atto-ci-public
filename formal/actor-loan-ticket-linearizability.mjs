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
let total=0;
const results=[];
for(const names of scenarios){
 const r=run(names,"atomic");
 if(r.histories!==1680||r.invalid!==0)throw Error("atomic model "+JSON.stringify(r));
 total+=r.histories;results.push({names,...r});
}
const mutants=[];
for(const mode of ["check-then-refund","torn-ledger","wrong-owner"]){
 const counts=scenarios.map(names=>({names,...run(names,mode)}));
 if(!counts.some(r=>r.invalid>0))throw Error("undetected "+mode);
 mutants.push({mode,invalid:counts.reduce((s,r)=>s+r.invalid,0),histories:counts.reduce((s,r)=>s+r.histories,0),witness:counts.find(r=>r.invalid>0).witness});
}
console.log(JSON.stringify({scope:"ABSTRACT_HOST_ONLY",total,results,mutants},null,2));
