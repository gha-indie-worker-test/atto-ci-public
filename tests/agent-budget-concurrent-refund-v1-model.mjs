// Finite SC ledger: two grants charged to spent, one authenticated refund of an initial hold.
// Compare/version/commit atomic; no provider authentication, weak memory, or liveness claim.
function verify(){
 const modes=["stale_accept","cached_deny","duplicate_refund","refund_without_hold"];
 let states=0,edges=0,complete=0,maxClock=0;
 const witnesses=Object.fromEntries(modes.map(m=>[m,0]));
 for(let cap=0;cap<=3;cap++)for(let held=0;held<=cap;held++)for(let a=1;a<=3;a++)for(let b=1;b<=3;b++){
  const amounts=[a,b,held],initFree=cap-held;
  const initial={free:initFree,held,spent:0,ver:0,clock:0,ops:Array.from({length:3},()=>({phase:0,start:0,end:0,ver:-1,free:-1,result:-1}))};
  function step(s,mode="normal"){
   const out=[];
   for(let i=0;i<3;i++){
    const o=s.ops[i],n=amounts[i];
    const put=(patch,ledger={})=>({...s,...ledger,clock:s.clock+1,ops:s.ops.map((x,j)=>i===j?{...x,...patch}:x)});
    if(o.phase===0)out.push(put({phase:1,start:s.clock+1}));
    if(o.phase===1){
     if(i===2){
      const ok=s.held>0;
      out.push(put({phase:3,end:s.clock+1,result:Number(ok)},{free:s.free+(ok?s.held:0),held:0,ver:s.ver+Number(ok)}));
      if(mode==="refund_without_hold"&&!ok)out.push(put({phase:3,end:s.clock+1,result:1},{free:s.free+1,ver:s.ver+1}));
     }else{
      out.push(put({phase:2,ver:s.ver,free:s.free}));
      if(mode==="cached_deny"&&n>initFree)out.push(put({phase:3,end:s.clock+1,result:0}));
     }
    }
    if(o.phase===2){
     if(o.ver===s.ver||mode==="stale_accept"&&n<=o.free){
      const ok=n<=o.free;
      out.push(put({phase:3,end:s.clock+1,result:Number(ok)},{free:s.free-(ok?n:0),spent:s.spent+(ok?n:0),ver:s.ver+Number(ok)}));
     }else out.push(put({phase:1,ver:-1,free:-1}));
    }
    if(i===2&&o.phase===3&&o.result===1&&mode==="duplicate_refund")out.push(put({},{free:s.free+n,ver:s.ver+1}));
   }
   return out;
  }
  function legal(s){
   if(s.free<0||s.held<0||s.spent<0||s.free+s.held+s.spent!==cap)return false;
   const done=s.ops.map((o,i)=>o.phase===3?i:-1).filter(i=>i>=0);
   function visit(left,free,h,spent,v){
    if(!left.length)return free===s.free&&h===s.held&&spent===s.spent&&v===s.ver;
    return left.some(i=>{
     const o=s.ops[i];
     if(left.some(j=>j!==i&&s.ops[j].end<o.start))return false;
     const n=amounts[i],ok=i===2?h>0:n<=free;
     if(Number(ok)!==o.result)return false;
     return visit(left.filter(j=>j!==i),free+(ok?(i===2?h:-n):0),i===2?0:h,spent+(ok&&i!==2?n:0),v+Number(ok));
    });
   }
   return visit(done,initFree,held,0,0);
  }
  const queue=[initial],seen=new Set([JSON.stringify(initial)]);
  for(let i=0;i<queue.length;i++){
   const s=queue[i];states++;maxClock=Math.max(maxClock,s.clock);
   if(!legal(s))throw Error("unsafe reference "+JSON.stringify({cap,held,a,b,s}));
   if(s.ops.every(o=>o.phase===3))complete++;
   for(const t of step(s)){edges++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t);}}
   for(const m of modes)for(const t of step(s,m))if(!legal(t))witnesses[m]++;
  }
 }
 if(Object.values(witnesses).some(n=>n===0))throw Error("missing mutation witness");
 return {states,edges,completed_histories:complete,max_clock:maxClock,witnesses};
}
console.log(JSON.stringify(verify(),null,2));
