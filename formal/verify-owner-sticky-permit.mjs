// Abstract single-owner sticky-permit handoff. Gate acquisition is serialized.
// No unrelated park, class initialization, JVM memory model or progress guarantee.
function explore(mode){
 const initial={stage:"outside",registered:false,permit:false,ready:false,reserved:true,sealed:false};
 const pred=s=>s.ready||(s.sealed&&!s.reserved);
 const todo=[{s:initial,path:[]}],seen=new Set([JSON.stringify(initial)]);
 let edges=0;
 for(let i=0;i<todo.length;i++){
  const {s,path}=todo[i];
  for(const op of ["check","register","park","publish","cancel","seal","spurious","reacquire","dispatch"]){
   const n={...s};let ok=false;
   const notify=()=>{
    if(!n.registered||mode==="no-signal")return;
    if(n.stage==="parked"){n.stage="woken";n.permit=false;}
    else if(mode!=="drop-early-permit")n.permit=true;
   };
   if(op==="check"&&s.stage==="outside"){n.stage="checking";ok=true;}
   if(op==="register"&&s.stage==="checking"&&!pred(s)){
    n.registered=mode!=="late-register";n.stage="gap";ok=true;
   }
   if(op==="park"&&s.stage==="gap"){
    n.registered=true;
    if(s.permit){n.stage="woken";n.permit=false;}else n.stage="parked";
    ok=true;
   }
   const unlocked=s.stage!=="checking";
   if(op==="publish"&&unlocked&&s.reserved){n.reserved=false;n.ready=true;notify();ok=true;}
   if(op==="cancel"&&unlocked&&s.reserved){n.reserved=false;notify();ok=true;}
   if(op==="seal"&&unlocked&&!s.sealed){n.sealed=true;notify();ok=true;}
   if(op==="spurious"&&s.stage==="parked"){n.stage="woken";ok=true;}
   if(op==="reacquire"&&s.stage==="woken"){n.registered=false;n.stage="checking";ok=true;}
   if(op==="dispatch"&&s.stage==="checking"&&pred(s)){n.ready=false;n.stage="outside";ok=true;}
   if(!ok)continue;edges++;
   if(n.stage==="parked"&&pred(n))return {mode,states:seen.size,edges,witness:[...path,op]};
   const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);todo.push({s:n,path:[...path,op]});}
  }
 }
 return {mode,states:seen.size,edges,witness:null};
}
const results=["correct","late-register","drop-early-permit","no-signal"].map(explore);
if(results[0].witness||results.slice(1).some(x=>!x.witness))throw Error("sticky permit model");
console.log(JSON.stringify(results));
console.log("ATTO_OWNER_STICKY_PERMIT_PASS mutants=3");
