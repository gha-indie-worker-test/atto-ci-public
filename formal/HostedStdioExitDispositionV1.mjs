// Finite abstract closed hosted ABI model; no actual compiler, OS or liveness refinement.
function verify(){
 const check=(b,m)=>{if(!b)throw Error(m)};
 const alphabet=[{fd:0,n:1},{fd:0,n:2},{fd:1,n:1},{fd:1,n:2}];
 let programs=[[]],front=[[]];
 for(let i=0;i<4;i++){front=front.flatMap(p=>alphabet.map(a=>[...p,a]));programs.push(...front);}
 function execute(p,cap,rejectAt,intended,flushOk,mutant=""){
  const accepted=[[],[]],attempts=[],events=[];let used=0,failed=false,shutdown=0;
  for(let i=0;i<p.length;i++){
   const r=p[i]; attempts.push(i);
   if(i===rejectAt||used+r.n>cap){failed=true;events.push(["reject",i]);if(mutant!=="continue-after-reject")break;continue;}
   used+=r.n;accepted[mutant==="cross-fd"?1-r.fd:r.fd].push(i);events.push(["admit",i]);
  }
  const root=failed?74:intended;
  if(mutant!=="skip-shutdown"){shutdown++;events.push(["seal",0],["seal",1]);}
  const drained=[[],[]],flushAttempts=[];
  if(shutdown){
   for(let fd=0;fd<2;fd++){
    flushAttempts.push(fd);
    drained[fd]=mutant==="reorder"?[...accepted[fd]].reverse():[...accepted[fd]];
    events.push(["flush",fd]);
    if(!flushOk[fd]&&mutant==="skip-peer")break;
   }
  }
  const status=mutant==="mask-failure"?0:root!==0?root:flushOk.every(Boolean)?0:74;
  return{attempts,accepted,used,shutdown,events,drained,flushAttempts,status};
 }
 function oracle(p,cap,rejectAt,intended,ok,r){
  let bytes=0,cut=p.length;
  for(let i=0;i<p.length;i++){bytes+=p[i].n;if(i===rejectAt||bytes>cap){cut=i;break;}}
  const prefix=p.slice(0,cut),ids=prefix.map((x,i)=>i);
  const exp=[0,1].map(fd=>ids.filter(i=>p[i].fd===fd));
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  check(eq(r.attempts,Array.from({length:Math.min(cut+1,p.length)},(_,i)=>i)),"admission after rejection");
  check(eq(r.accepted,exp),"descriptor identity or prefix");
  check(r.used===prefix.reduce((n,x)=>n+x.n,0)&&r.used<=cap,"bounded accepted bytes");
  check(r.shutdown===1,"shutdown exactly once");
  check(eq(r.flushAttempts,[0,1]),"both flush attempts");
  check(eq(r.events.filter(x=>x[0]==="seal"),[["seal",0],["seal",1]]),"both seals");
  check(r.events.findLastIndex(x=>x[0]==="seal")<r.events.findIndex(x=>x[0]==="flush"),"seal before drain");
  check(eq(r.drained,exp),"per-endpoint FIFO attempt");
  check(r.status===(cut<p.length?74:intended===1?1:ok[0]&&ok[1]?0:74),"exit disposition");
 }
 let cases=0,failedAdmission=0,failedFlush=0;const mutants=["continue-after-reject","cross-fd","reorder","skip-shutdown","skip-peer","mask-failure"],caught=new Set();
 for(const p of programs)for(let cap=1;cap<=4;cap++)for(let reject=-1;reject<p.length;reject++)for(const intended of [0,1])for(const a of [false,true])for(const b of [false,true]){
  const ok=[a,b],r=execute(p,cap,reject,intended,ok);oracle(p,cap,reject,intended,ok,r);cases++;
  if(r.events.some(x=>x[0]==="reject"))failedAdmission++;if(!a||!b)failedFlush++;
  for(const m of mutants)if(!caught.has(m)){try{oracle(p,cap,reject,intended,ok,execute(p,cap,reject,intended,ok,m));}catch{caught.add(m);}}
 }
 check(caught.size===mutants.length,"surviving mutation");
 return {programs:programs.length,cases,failedAdmission,failedFlush,mutationsRejected:caught.size,guestExecutions:0};
}
console.log(JSON.stringify(verify()));
