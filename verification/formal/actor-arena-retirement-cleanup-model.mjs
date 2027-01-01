// Abstract state model, not a C# or other backend refinement proof.
// Models new authority sealed at retirement; admitted physical turn retains cleanup access.
// Two epochs, two generations, two non-reused pins, one read loan and scratch issuance per epoch.
// Assumes atomic operations and infallible reclaim. No allocator, pointer, scheduler or liveness proof.
// Run: node verification/formal/actor-arena-retirement-cleanup-model.mjs
function lifecycle(){
 const mutants=["baseline","metadata-only","stale-generation","stale-scratch","foreign-turn","off-carrier","write-under-loan","drop-under-loan","new-after-retire","deny-retired-cleanup","ignore-pin","ignore-loan","ignore-turn","duplicate-pin-release","duplicate-loan-release","double-reclaim","missing-reclaim"];
 const initial={epoch:0,active:false,retired:false,gen:0,live:false,issued:0,pins:0,pinCount:0,loan:0,loanCount:0,loanGen:0,scratch:0,reclaims:0};
 const pop=x=>(x&1)+((x>>1)&1);
 function explore(m){
  const queue=[[initial,[]]], seen=new Set([JSON.stringify(initial)]);let edges=0;
  for(let i=0;i<queue.length;i++){
   const [s,path]=queue[i],fail=why=>({mutant:m,states:seen.size,edges,witness:[...path,why]});
   const eligible=s.retired&&!s.active&&s.pins===0&&s.loan!==1;
   if(s.pinCount!==pop(s.pins)||(s.pins&~s.issued)!==0||s.loanCount!==Number(s.loan===1))return fail("owner ledger mismatch");
   if(s.loan===1&&(!s.live||s.loanGen!==s.gen))return fail("read loan lost its allocation");
   if(s.reclaims!==Number(eligible)||(s.reclaims&&s.live))return fail("exactly-once quiescent reclaim");
   // Existing valid physical turns retain cleanup access after retirement.
   // New allocation/loan/pin admission requires !retired.
   const physical=s.active&&!s.reclaims;
   const admitted=physical&&!s.retired;
   for(const op of ["allocate","loan","pin","scratch"]){
    const allowed=physical&&(!s.retired||m==="new-after-retire");
    if(allowed!==admitted)return fail("new "+op+" admission differs");
   }
   if(physical){
    for(const sameArena of [false,true])for(const sameCarrier of [false,true])for(const exact of [false,true]){
     const validTurn=sameArena&&sameCarrier;
     const candidateTurn=(sameArena||m==="foreign-turn")&&(sameCarrier||m==="off-carrier")&&(!s.retired||m!=="deny-retired-cleanup");
     if(s.live)for(let g=1;g<=s.gen;g++)for(const op of ["read","write","drop"]){
      const expected=validTurn&&exact&&g===s.gen&&(op==="read"||s.loan!==1);
      const accepted=candidateTurn&&(exact||m==="metadata-only")&&(g===s.gen||m==="stale-generation")&&(op==="read"||s.loan!==1||m===op+"-under-loan");
      if(expected!==accepted)return fail(op+" authority differs (arena="+sameArena+", carrier="+sameCarrier+", exact="+exact+", generation="+g+")");
     }
     for(let e=1;e<=s.epoch;e++)if(s.scratch&(1<<(e-1))){
      const expected=validTurn&&exact&&e===s.epoch;
      const accepted=candidateTurn&&(exact||m==="metadata-only")&&(e===s.epoch||m==="stale-scratch");
      if(expected!==accepted)return fail("scratch authority differs (epoch="+e+", exact="+exact+")");
     }
    }
   }
   const add=(event,delta)=>{
    let t={...s,...delta};
    const reclaim=t.retired&&(!t.active||m==="ignore-turn")&&(t.pinCount===0||m==="ignore-pin")&&(t.loanCount===0||m==="ignore-loan");
    if(reclaim&&m!=="missing-reclaim"&&(t.reclaims===0||m==="double-reclaim"))t={...t,reclaims:t.reclaims+1,live:false};
    const k=JSON.stringify(t);edges++;if(!seen.has(k)){seen.add(k);queue.push([t,[...path,event]])}
   };
   if(!s.active&&!s.retired&&s.epoch<2)add("enter",{active:true,epoch:s.epoch+1});
   if(s.active)add("exit",{active:false});
   add(s.retired?"retire again":"retire",{retired:true});
   if(physical&&s.live&&s.loan!==1)add("drop",{live:false});
   if(admitted){
    if(!s.live&&s.gen<2)add("allocate",{gen:s.gen+1,live:true});
    if(s.live&&s.loan===0)add("loan",{loan:1,loanCount:1,loanGen:s.gen});
    const bit=1<<(s.epoch-1);
    if(!(s.scratch&bit))add("scratch",{scratch:s.scratch|bit});
    for(let j=0;j<2;j++){const b=1<<j;if(!(s.issued&b))add("pin "+j,{issued:s.issued|b,pins:s.pins|b,pinCount:s.pinCount+1})}
   }
   if(s.loan===1)add("release loan",{loan:2,loanCount:0});
   else if(s.loan===2)add("duplicate release loan",{loanCount:s.loanCount-Number(m==="duplicate-loan-release")});
   for(let j=0;j<2;j++){const b=1<<j;if(s.pins&b)add("release pin "+j,{pins:s.pins&~b,pinCount:s.pinCount-1});else if(s.issued&b)add("duplicate release pin "+j,{pinCount:s.pinCount-Number(m==="duplicate-pin-release")})}
  }
  return {mutant:m,states:seen.size,edges,witness:null};
 }
 const results=mutants.map(explore);
 if(results[0].witness||results[0].states<1000||results[0].edges<3000||results.slice(1).some(r=>!r.witness))throw Error("proof or mutation failure "+JSON.stringify(results));
 return results;
}
for(const row of lifecycle()) console.log(JSON.stringify(row));
