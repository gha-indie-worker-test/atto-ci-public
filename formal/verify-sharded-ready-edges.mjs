// Two shards, two one-shot publications per shard, one owner.
// Queue edges and bit transitions are atomic under each shard's abstract mutex.
// Notifications occur separately from publication; progress and weak memory excluded.
function explore(mode){
 const initial={stage:"start",queue:[0,0],bits:0,used:0,pending:0,dirty:false,snapshot:0,cursor:0,selected:0};
 const key=JSON.stringify,todo=[{s:initial,path:[]}],seen=new Set([key(initial)]);
 let edges=0;
 for(let i=0;i<todo.length;i++){
  const {s,path}=todo[i];
  for(const op of ["begin","snapshot","inspect","check","spurious",...Array.from({length:4},(_,j)=>"publish"+j),...Array.from({length:4},(_,j)=>"notify"+j)]){
   const n=JSON.parse(key(s));let ok=false;
   if(op==="begin"&&s.stage==="start"){n.dirty=false;n.stage="snapshot";ok=true;}
   if(op==="snapshot"&&s.stage==="snapshot"){
    n.snapshot=s.bits;n.stage=s.bits?"inspect":"check";
    n.selected=s.bits&(1<<s.cursor)?s.cursor:1-s.cursor;ok=true;
   }
   if(op==="inspect"&&s.stage==="inspect"){
    const k=s.selected,b=1<<k;
    if(n.queue[k]>0){
     n.queue[k]--;
     if(n.queue[k]===0||mode==="clear-every-pop")n.bits&=~b;
     n.cursor=1-k;n.stage="start";
    }else n.stage="check";
    ok=true;
   }
   if(op==="check"&&s.stage==="check"){n.stage=s.dirty?"start":"wait";ok=true;}
   if(op==="spurious"&&s.stage==="wait"){n.stage="start";ok=true;}
   if(op.startsWith("publish")){
    const j=Number(op.at(-1)),p=1<<j,k=j>>1,b=1<<k;
    if(!(s.used&p)){
     n.used|=p;const first=n.queue[k]===0;n.queue[k]++;
     if(first){if(mode!=="omit-first-mark")n.bits|=b;n.pending|=p;}
     ok=true;
    }
   }
   if(op.startsWith("notify")){
    const p=1<<Number(op.at(-1));
    if(s.pending&p){
     n.pending&=~p;
     if(mode!=="omit-edge-notify"){n.dirty=true;if(s.stage==="wait")n.stage="start";}
     ok=true;
    }
   }
   if(!ok)continue;edges++;
   const expected=Number(n.queue[0]>0)+2*Number(n.queue[1]>0);
   const valid=n.bits===expected&&!(n.stage==="wait"&&expected!==0&&n.pending===0);
   if(!valid)return {mode,states:seen.size,edges,witness:[...path,op]};
   const k=key(n);if(!seen.has(k)){seen.add(k);todo.push({s:n,path:[...path,op]});}
  }
 }
 return {mode,states:seen.size,edges,witness:null};
}
const results=["correct","omit-first-mark","clear-every-pop","omit-edge-notify"].map(explore);
if(results[0].witness||results.slice(1).some(x=>!x.witness))throw Error("ready edge invariant");
console.log(JSON.stringify(results));
console.log("ATTO_READY_EDGES_PASS mutants=3");
