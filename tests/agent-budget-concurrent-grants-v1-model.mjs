// Abstract finite two-client grant-only ledger. Atomic compare/version/commit assumed.
// No refunds, external effects, machine memory ordering, or liveness theorem.
function verify_concurrent_grants(){
  const modes=["stale_accept","stale_reject","double_commit"];
  let states=0,edges=0,checked=0,max_clock=0;
  const witnesses=Object.fromEntries(modes.map(m=>[m,0]));
  for(let cap=0;cap<=4;cap++)for(let a=1;a<=4;a++)for(let b=1;b<=4;b++){
    const req=[a,b];
    const initial={free:cap,ver:0,clock:0,ops:[{p:0,read:-1,snap:-1,start:0,end:0,result:-1},{p:0,read:-1,snap:-1,start:0,end:0,result:-1}]};
    function successors(s,mode="normal"){
      const out=[];
      for(let i=0;i<2;i++){
        const op=s.ops[i],r=req[i];
        const put=(patch,ledger={})=>({...s,...ledger,clock:s.clock+1,ops:s.ops.map((v,j)=>j===i?{...v,...patch}:v)});
        if(op.p===0)out.push(put({p:1,start:s.clock+1}));
        if(op.p===1)out.push(put({p:2,read:s.ver,snap:s.free}));
        if(op.p===2){
          if(op.read===s.ver||mode==="stale_accept"&&r<=op.snap||mode==="stale_reject"&&r>op.snap){
            const accepted=r<=op.snap;
            out.push(put({p:3,result:accepted?1:0,end:s.clock+1},{free:s.free-(accepted?r:0),ver:s.ver+(accepted?1:0)}));
          }else{out.push(put({p:1,read:-1,snap:-1}));}
        }
        if(op.p===3&&op.result===1&&mode==="double_commit")out.push(put({}, {free:s.free-r,ver:s.ver+1}));
      }
      return out;
    }
    function legal(s){
      if(s.free<0||s.free!==cap-s.ops.reduce((n,o,i)=>n+(o.result===1?req[i]:0),0))return false;
      if(s.ver!==s.ops.filter(o=>o.result===1).length)return false;
      const completed=s.ops.map((o,i)=>o.p===3?i:-1).filter(i=>i>=0);
      if(completed.length===0)return true;
      const orders=completed.length===1?[completed]:[completed,[...completed].reverse()];
      return orders.some(order=>{
        let remain=cap;
        for(let k=0;k<order.length;k++){
          const i=order[k],o=s.ops[i];
          for(let j=k+1;j<order.length;j++)if(s.ops[order[j]].end<o.start)return false;
          const ok=req[i]<=remain;
          if(Number(ok)!==o.result)return false;
          if(ok)remain-=req[i];
        }
        return remain===s.free;
      });
    }
    const seen=new Set([JSON.stringify(initial)]),queue=[initial];
    for(let i=0;i<queue.length;i++){
      const s=queue[i];states++;max_clock=Math.max(max_clock,s.clock);
      if(!legal(s))throw Error("illegal reachable "+JSON.stringify({cap,req,s}));
      if(s.ops.every(o=>o.p===3))checked++;
      for(const t of successors(s)){edges++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t);}}
      for(const m of modes)for(const t of successors(s,m))if(!legal(t))witnesses[m]++;
    }
  }
  // Grant-only monotone credit: stale denials may still be legal.
  if(witnesses.stale_accept===0||witnesses.double_commit===0||witnesses.stale_reject!==0)throw Error("mutation mismatch");
  return {states,edges,completed_histories:checked,max_clock,witnesses};
}
console.log(JSON.stringify(verify_concurrent_grants(),null,2));
