// Abstract bounded park recovery, not actual Java timing or memory-model proof.
// One wait episode, positive finite abstract deadline, sticky permit may be lost.
function verify(slice,remaining,mode){
 const initial={stage:"check",ready:false,permit:false,left:remaining,park:0};
 const key=JSON.stringify,q=[{s:initial,path:[]}],seen=new Set([key(initial)]);
 let edges=0;
 for(let i=0;i<q.length;i++){
  const {s,path}=q[i];
  for(const op of ["register","publish","lose","park","tick","spurious","recheck"]){
   const n={...s};let ok=false;
   if(op==="register"&&s.stage==="check"&&!s.ready&&s.left>0){n.stage="gap";ok=true;}
   if(op==="publish"&&!s.ready&&["gap","parked","wake"].includes(s.stage)){n.ready=true;n.permit=true;if(s.stage==="parked"){n.stage="wake";n.permit=false;}ok=true;}
   if(op==="lose"&&s.stage==="gap"&&s.permit){n.permit=false;ok=true;}
   if(op==="park"&&s.stage==="gap"){
    n.stage=s.permit?"wake":"parked";n.permit=false;
    n.park=mode==="unbounded-park"?s.left:Math.min(slice,s.left);ok=true;
   }
   if(op==="tick"&&s.stage==="parked"){
    n.left--;n.park--;
    if(n.park===0&&mode!=="ignore-slice")n.stage="wake";
    ok=true;
   }
   if(op==="spurious"&&s.stage==="parked"){n.stage="wake";ok=true;}
   if(op==="recheck"&&s.stage==="wake"){
    n.stage=s.ready&&mode!=="timeout-first"?"ran":s.left===0?"timeout":s.ready?"ran":"check";
    ok=true;
   }
   if(!ok)continue;edges++;
   const safe=n.left>=0&&n.left<=s.left
     &&(n.stage!=="parked"||(n.park>0&&n.park<=slice&&n.park<=n.left))
     &&(n.stage!=="timeout"||!n.ready)
     &&(n.stage!=="ran"||n.ready);
   if(!safe)return {mode,slice,remaining,states:seen.size,edges,witness:[...path,op]};
   const k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,path:[...path,op]});}
  }
 }
 return {mode,slice,remaining,states:seen.size,edges,witness:null};
}
const good=[1,2,3].flatMap(s=>[1,2,3,4,5].map(r=>verify(s,r,"correct")));
const bad=["unbounded-park","ignore-slice","timeout-first"].map(m=>verify(1,3,m));
if(good.some(x=>x.witness)||bad.some(x=>!x.witness))throw Error("bounded park invariant");
console.log(JSON.stringify({profiles:good.length,states:good.reduce((n,x)=>n+x.states,0),edges:good.reduce((n,x)=>n+x.edges,0),bad}));
console.log("ATTO_BOUNDED_PARK_PASS profiles=15 mutants=3");
