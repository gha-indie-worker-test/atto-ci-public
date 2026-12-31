// Bounded monitor predicate model, single owner and serialized producers.
// WAIT registration atomically releases the monitor; a notified owner
// rechecks the predicate after reacquisition. No timing or fairness proof.
function explore(cap,mode){
 const initial={r:0,q:0,sealed:false,owner:"outside"};
 const todo=[{s:initial,path:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0,waiting=0,drained=0;
 const predicate=s=>s.q>0||(s.sealed&&s.r===0&&s.q===0&&s.owner!=="active");
 for(let i=0;i<todo.length;i++){
  const {s,path}=todo[i];
  if(s.owner==="wait")waiting++;
  if(s.owner==="drained")drained++;
  const actions=["check","sleep","reserve","complete","cancel","seal","spurious","recheck","return"];
  for(const op of actions){
   const n={...s};let accepted=false;
   const producer=s.owner!=="check";
   const live=s.r+s.q+Number(s.owner==="active");
   const notify=()=>{if(n.owner==="wait")n.owner="notified"};
   if(op==="check"&&s.owner==="outside"){n.owner="check";accepted=true}
   if(op==="sleep"&&s.owner==="check"){
    if(s.q>0){n.q--;n.owner="active"}
    else if(predicate(s)){n.owner="drained"}
    else n.owner=mode==="registration-gap"?"gap":"wait";
    accepted=true;
   }
   if(op==="sleep"&&s.owner==="gap"){n.owner="wait";accepted=true}
   if(op==="reserve"&&producer&&!s.sealed&&live<cap){n.r++;accepted=true}
   if(op==="complete"&&producer&&s.r>0){n.r--;n.q++;if(mode!=="miss-publish")notify();accepted=true}
   if(op==="cancel"&&producer&&s.r>0){n.r--;if(mode!=="miss-cancel")notify();accepted=true}
   if(op==="seal"&&producer&&!s.sealed){n.sealed=true;if(mode!=="miss-seal")notify();accepted=true}
   if(op==="spurious"&&s.owner==="wait"){n.owner="notified";accepted=true}
   if(op==="recheck"&&s.owner==="notified"){n.owner="check";accepted=true}
   if(op==="return"&&s.owner==="active"){n.owner="outside";accepted=true}
   if(!accepted)continue;
   edges++;
   const ok=n.r>=0&&n.q>=0&&n.r+n.q+Number(n.owner==="active")<=cap
     &&(n.owner!=="wait"||!predicate(n))
     &&(n.owner!=="drained"||(n.sealed&&n.r===0&&n.q===0));
   if(!ok)return {cap,mode,states:seen.size,edges,witness:[...path,op],state:n};
   const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);todo.push({s:n,path:[...path,op]})}
  }
 }
 return {cap,mode,states:seen.size,edges,waiting,drained,witness:null};
}
const positive=[1,2,3,4].map(c=>explore(c,"correct"));
const negative=["registration-gap","miss-publish","miss-cancel","miss-seal"].map(m=>explore(2,m));
if(positive.some(x=>x.witness||!x.waiting||!x.drained)||negative.some(x=>!x.witness))throw Error("wake invariant");
console.log(JSON.stringify({positive,negative}));
console.log("ATTO_OWNER_MONITOR_WAKE_PASS mutants=4");
