// Two shards, one owner. Local FIFO only; no global FIFO or fairness claim.
// Finite generations, explicit slot/queue state, immutable shard-tagged ticket abstraction.
function explore(caps,limit,mode){
 const initial={sealed:false,active:null,shards:caps.map(n=>({next:0,queue:[],slots:Array.from({length:n},()=>({g:0,p:"F",stamp:0}))}))};
 const key=JSON.stringify,q=[{s:initial,path:[]}],seen=new Set([key(initial)]);
 let edges=0,accepted=0;
 function invariant(s){
  let active=0;
  for(let k=0;k<s.shards.length;k++){
   const x=s.shards[k];
   if(new Set(x.queue).size!==x.queue.length)return false;
   const ready=x.slots.map((v,i)=>({v,i})).filter(z=>z.v.p==="Q").sort((a,b)=>a.v.stamp-b.v.stamp).map(z=>z.i);
   if(key(ready)!==key(x.queue))return false;
   for(let i=0;i<x.slots.length;i++){
    const v=x.slots[i];
    if(v.g<0||v.g>limit||v.p!=="F"&&v.g===0)return false;
    if(v.p==="A"){active++;if(key(s.active)!==key([k,i]))return false;}
   }
   const available=x.slots.filter(v=>v.p==="F"&&v.g<limit).length;
   const retired=x.slots.filter(v=>v.p==="F"&&v.g===limit).length;
   const live=x.slots.filter(v=>v.p!=="F").length;
   if(available+retired+live!==caps[k])return false;
  }
  return active<=1&&active===Number(s.active!==null);
 }
 for(let p=0;p<q.length;p++){
  const {s,path}=q[p];
  const actions=[["seal",0,0],["return",0,0]];
  for(let k=0;k<2;k++){
   actions.push(["dispatch",k,0]);
   for(let i=0;i<caps[k];i++)for(const op of ["reserve","complete","cancel","foreign"])actions.push([op,k,i]);
  }
  for(const a of actions){
   const [op,k,i]=a,n=JSON.parse(key(s)),x=n.shards[k],v=x.slots[i];let ok=false,expected=null;
   if(op==="seal"){n.sealed=true;ok=true;}
   if(op==="return"&&s.active){const [j,l]=s.active;n.shards[j].slots[l].p="F";n.active=null;ok=true;}
   if(op==="reserve"&&(!s.sealed||mode==="late-admit")&&v.p==="F"&&v.g<limit){v.g++;v.p="R";ok=true;}
   if((op==="complete"||op==="foreign"&&mode==="wrong-route")&&v.p==="R"){v.p="Q";v.stamp=++x.next;x.queue.push(i);ok=true;}
   if(op==="cancel"&&v.p==="R"){v.p="F";ok=true;}
   if(op==="dispatch"&&(!s.active||mode==="double-active")&&x.queue.length){
    expected=x.queue[0];const chosen=mode==="lifo"?x.queue.pop():x.queue.shift();
    x.slots[chosen].p=mode==="early-release"?"F":"A";n.active=[k,chosen];ok=true;
   }
   edges++;if(ok)accepted++;
   const valid=invariant(n)&&!(op==="reserve"&&s.sealed&&ok)&&!(op==="foreign"&&ok)
    &&!(op==="dispatch"&&ok&&(s.active!==null||n.active[1]!==expected))
    &&(ok||key(n)===key(s));
   if(!valid)return {caps,limit,mode,states:seen.size,edges,accepted,witness:[...path,a]};
   const k2=key(n);if(!seen.has(k2)){seen.add(k2);q.push({s:n,path:[...path,a]});}
  }
 }
 return {caps,limit,mode,states:seen.size,edges,accepted,witness:null};
}
const correct=[explore([1,1],2,"correct"),explore([1,2],1,"correct"),explore([2,2],1,"correct")];
const mutants=["late-admit","wrong-route","double-active","lifo","early-release"].map(m=>explore([2,2],1,m));
if(correct.some(r=>r.witness)||mutants.some(r=>!r.witness))throw Error("sharded invariant");
console.log(JSON.stringify({correct,mutants}));
console.log("ATTO_SHARDED_COMPLETION_PASS profiles=3 mutants=5");
