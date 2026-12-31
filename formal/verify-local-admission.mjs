// Two shard, one attempted admission per shard. SC event abstraction.
// Registration and final global-close check are distinct events.
// Counts are guard debt, not completion credits. No weak-memory or progress proof.
function explore(mode){
 const initial={closing:false,sealed:false,closed:[false,false],count:[0,0],phase:["idle","idle"]};
 const key=JSON.stringify,q=[{s:initial,path:[]}],seen=new Set([key(initial)]);
 let edges=0;
 for(let i=0;i<q.length;i++){
  const {s,path}=q[i];
  for(const [op,k] of [["close",0],["seal",0],...[0,1].flatMap(k=>["start","register","check","finish","localClose"].map(op=>[op,k]))]){
   const n=JSON.parse(key(s));let ok=false;
   const phase=s.phase[k];
   if(op==="close"&&!s.closing){n.closing=true;ok=true;}
   if(op==="localClose"&&s.closing&&!s.closed[k]){n.closed[k]=true;ok=true;}
   if(op==="start"&&phase==="idle"&&!s.closing){n.phase[k]="tentative";ok=true;}
   if(op==="register"&&phase==="tentative"){
    if(s.closed[k])n.phase[k]="done";else{n.phase[k]="registered";n.count[k]++;}
    ok=true;
   }
   if(op==="check"&&phase==="registered"){
    if(s.closing&&mode!=="omit-recheck"){
     n.phase[k]="done";if(mode!=="omit-refund")n.count[k]--;
    }else n.phase[k]="admitted";
    ok=true;
   }
   if(op==="finish"&&phase==="admitted"){n.phase[k]="done";n.count[k]--;ok=true;}
   if(op==="seal"&&s.closing&&!s.sealed&&s.closed.every(Boolean)&&(mode==="early-seal"||s.count.every(x=>x===0))){n.sealed=true;ok=true;}
   if(!ok)continue;edges++;
   const valid=n.count.every((v,k)=>v===Number(["registered","admitted"].includes(n.phase[k])))
    &&!(op==="check"&&s.closing&&n.phase[k]==="admitted")
    &&(!n.sealed||(n.closing&&n.closed.every(Boolean)&&n.count.every(x=>x===0)))
    &&!(s.sealed&&!n.sealed);
   if(!valid)return {mode,states:seen.size,edges,witness:[...path,[op,k]]};
   const k2=key(n);if(!seen.has(k2)){seen.add(k2);q.push({s:n,path:[...path,[op,k]]});}
  }
 }
 return {mode,states:seen.size,edges,witness:null};
}
const r=["correct","omit-recheck","omit-refund","early-seal"].map(explore);
if(r[0].witness||r.slice(1).some(x=>!x.witness))throw Error("local admission invariant");
console.log(JSON.stringify(r));
console.log("ATTO_LOCAL_ADMISSION_PASS mutants=3");
