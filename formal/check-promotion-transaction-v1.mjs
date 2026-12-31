// Bounded transactional promotion model: two invocation slots, two epochs.
// Source remains charged until commit. Reservation never publishes on cancel.
// Abstract serialized state machine only: not production concurrency refinement.
const actions=[];for(const i of [0,1])for(const op of ["reserve","commit","cancel"])for(const token of [1,2])actions.push({i,op,token});
const charge=s=>s.reduce((v,x)=>v+x.size*(x.phase==="reserved"?2:1),0);
function step(s,a,cap,mutant=""){
 const old=s[a.i],n=s.map(x=>({...x})),x=n[a.i];
 if(a.op==="reserve"){
  if(old.phase!=="stack"||old.epoch===2||a.token!==old.epoch+1)return null;
  if(mutant!=="ignorePeak"&&charge(s)+old.size>cap)return null;
  x.phase="reserved";x.epoch=a.token;
 }else{
  if(old.phase!=="reserved"||(mutant!=="ignoreEpoch"&&a.token!==old.epoch))return null;
  x.phase=a.op==="commit"||mutant==="cancelPublishes"?"heap":"stack";
  if(mutant==="peerCancel"&&a.op==="cancel"&&s[1-a.i].phase==="reserved")n[1-a.i].phase="stack";
 }
 return n;
}
function oracle(s,a,cap,n){
 const old=s[a.i];
 const physical=t=>t.filter(x=>x.phase!=="heap").reduce((v,x)=>v+x.size,0)+t.filter(x=>x.phase!=="stack").reduce((v,x)=>v+x.size,0);
 const allowed=a.op==="reserve"?old.phase==="stack"&&old.epoch<2&&a.token===old.epoch+1&&physical(s)+old.size<=cap:old.phase==="reserved"&&a.token===old.epoch;
 if(Boolean(n)!==allowed)return "admission";
 if(!n)return null;
 if(physical(n)>cap)return "physical cap";
 if(JSON.stringify(n[1-a.i])!==JSON.stringify(s[1-a.i]))return "peer mutation";
 const x=n[a.i];
 if(x.size!==old.size||x.phase!==({reserve:"reserved",commit:"heap",cancel:"stack"})[a.op]||x.epoch!==(a.op==="reserve"?a.token:old.epoch))return "publication or rollback";
 if(physical(n)-physical(s)!==(a.op==="reserve"?old.size:-old.size))return "accounting";
 return null;
}
function explore(mutant=""){
 let configurations=0,states=0,attempts=0,admitted=0;
 for(const a of [1,2])for(const b of [1,2])for(let cap=a+b;cap<=6;cap++){
  configurations++;
  const start=[a,b].map(size=>({size,epoch:0,phase:"stack"})),q=[{s:start,trace:[]}],seen=new Set([JSON.stringify(start)]);
  for(let k=0;k<q.length;k++)for(const action of actions){
   const {s,trace}=q[k];attempts++;const n=step(s,action,cap,mutant),error=oracle(s,action,cap,n);
   if(error)return {error,trace:[...trace,action]};
   if(!n)continue;admitted++;const key=JSON.stringify(n);
   if(!seen.has(key)){seen.add(key);q.push({s:n,trace:[...trace,action]});}
  }
  states+=seen.size;
 }
 return {configurations,states,attempts,admitted};
}
const correct=explore();if(correct.error)throw Error(JSON.stringify(correct));
const mutants={};for(const m of ["ignorePeak","ignoreEpoch","cancelPublishes","peerCancel"]){mutants[m]=explore(m);if(!mutants[m].error)throw Error("surviving "+m);}
let s=[1,1].map(size=>({size,epoch:0,phase:"stack"}));
for(const [op,token] of [["reserve",1],["cancel",1],["reserve",2]]){s=step(s,{i:0,op,token},4);if(!s)throw Error("replay setup");}
for(const op of ["commit","cancel"])if(step(s,{i:0,op,token:1},4))throw Error("stale issued token accepted");
if(step(s,{i:0,op:"commit",token:1},4,"ignoreEpoch")[0].phase!=="heap")throw Error("negative control");
console.log(JSON.stringify({correct,mutants,issuedTokenReplay:"PASS"}));
