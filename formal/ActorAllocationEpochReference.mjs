// Two actor slots, two generations, one unique receipt per generation.
// Sequential atomic transition abstraction; not actual runtime linearizability.
function verify() {
  const check=(b,m)=>{if(!b)throw Error(m)};
  const copy=s=>({epoch:s.epoch.slice(),live:s.live.slice(),phase:s.phase.slice(),used:s.used.slice()});
  const key=s=>JSON.stringify(s);
  const mutants={oldCommit:0,oldRefund:0,omitGlobal:0,peerRetire:0,epochReuse:0};
  let scenarios=0,states=0,edges=0,denied=0,retired=0,reborn=0,staleCommit=0,staleRefund=0,globalDenied=0;
  // phase 0 absent, 1 prepared, 2 charged, 3 rejected, 4 closed.
  for(const weights of [[1,2,2,1],[2,1,1,2]]) for(const cap of [1,2]) for(const global of [0,1,2,3]){
    scenarios++;
    const initial={epoch:[0,0],live:[true,true],phase:[0,0,0,0],used:[0,0]};
    const total=s=>s.used[0]+s.used[1];
    const derived=s=>[0,1].map(a=>s.phase.reduce((n,p,i)=>n+(p===2&&Math.floor(i/2)===a?weights[i]:0),0));
    const ops=[];
    for(let i=0;i<4;i++)for(const op of ["prepare","commit","refund"])ops.push([op,i]);
    for(let a=0;a<2;a++)for(const op of ["retire","reincarnate"])ops.push([op,a]);
    function candidate(s,[op,i],mut=""){
      const n=copy(s);let outcome="denied";
      if(op==="retire"||op==="reincarnate"){
        const a=i,k=2*a+s.epoch[a];
        if(op==="retire"&&s.live[a]){
          n.live[a]=false;if(s.phase[k]===2)n.phase[k]=4;n.used[a]=0;
          if(mut==="peerRetire")n.used[1-a]=0;
          outcome="retired";
        }else if(op==="reincarnate"&&!s.live[a]&&s.epoch[a]===0){
          n.epoch[a]=mut==="epochReuse"?0:1;n.live[a]=true;outcome="reincarnated";
        }
      }else{
        const a=Math.floor(i/2),e=i%2,w=weights[i],current=s.live[a]&&s.epoch[a]===e;
        if(op==="prepare"&&current&&s.phase[i]===0){n.phase[i]=1;outcome="prepared";}
        else if(op==="commit"&&s.phase[i]===1){
          const admitted=(current||(mut==="oldCommit"&&s.live[a]))&&w<=cap-s.used[a]&&(mut==="omitGlobal"||w<=global-total(s));
          n.phase[i]=admitted?2:3;
          if(admitted){n.used[a]+=w;outcome="accepted";}else outcome="rejected";
        }else if(op==="refund"&&current&&s.phase[i]===2){n.phase[i]=4;n.used[a]-=w;outcome="refunded";}
        else if(op==="refund"&&mut==="oldRefund"&&!current&&s.phase[i]===4&&s.live[a]&&s.used[a]>0){
          n.used[a]-=w;outcome="refunded";
        }
      }
      return {outcome,n};
    }
    function oracle(s,[op,i]){
      const n=copy(s);let outcome="denied";
      if(op==="retire"&&s.live[i]){
        n.live[i]=false;
        for(let k=2*i;k<2*i+2;k++)if(n.phase[k]===2)n.phase[k]=4;
        outcome="retired";
      }else if(op==="reincarnate"&&!s.live[i]&&s.epoch[i]===0){
        n.live[i]=true;n.epoch[i]=1;outcome="reincarnated";
      }else if(op!=="retire"&&op!=="reincarnate"){
        const a=Math.floor(i/2),current=s.live[a]&&s.epoch[a]===i%2;
        if(op==="prepare"&&current&&s.phase[i]===0){n.phase[i]=1;outcome="prepared";}
        if(op==="commit"&&s.phase[i]===1){
          n.phase[i]=2;const d=derived(n);
          if(current&&d[a]<=cap&&d[0]+d[1]<=global)outcome="accepted";
          else{n.phase[i]=3;outcome="rejected";}
        }
        if(op==="refund"&&current&&s.phase[i]===2){n.phase[i]=4;outcome="refunded";}
      }
      n.used=derived(n);return {outcome,n};
    }
    const queue=[initial],seen=new Set([key(initial)]);
    for(let j=0;j<queue.length;j++){
      const s=queue[j];states++;
      check(key(s.used)===key(derived(s))&&total(s)<=global&&s.used.every((u,a)=>u>=0&&u<=cap&&(s.live[a]||u===0)),"conservation");
      for(let i=0;i<4;i++)if(s.phase[i]===2)check(s.live[Math.floor(i/2)]&&s.epoch[Math.floor(i/2)]===i%2,"epoch fence");
      for(const o of ops){
        const a=candidate(s,o),b=oracle(s,o),[op,i]=o;
        check(key(a)===key(b),"independent oracle");edges++;
        if(a.outcome==="denied"){denied++;check(key(a.n)===key(s),"denial frame");}
        if(a.outcome==="retired")retired++;
        if(a.outcome==="reincarnated")reborn++;
        if(op==="commit"||op==="refund"){
          const owner=Math.floor(i/2),current=s.live[owner]&&s.epoch[owner]===i%2;
          if(op==="commit"&&!current&&s.phase[i]===1){check(a.outcome==="rejected"&&key(a.n.used)===key(s.used),"stale commit");staleCommit++;}
          if(op==="refund"&&!current&&s.phase[i]===4){check(a.outcome==="denied"&&key(a.n)===key(s),"stale refund");staleRefund++;}
          if(op==="commit"&&current&&s.phase[i]===1&&weights[i]<=cap-s.used[owner]&&weights[i]>global-total(s)){check(a.outcome==="rejected","global competition");globalDenied++;}
        }
        const owner=op==="retire"||op==="reincarnate"?i:Math.floor(i/2);
        check(a.n.used[1-owner]===s.used[1-owner],"peer accounting");
        for(const m of Object.keys(mutants))if(key(candidate(s,o,m))!==key(b))mutants[m]++;
        const k=key(a.n);if(!seen.has(k)){seen.add(k);queue.push(a.n);}
      }
    }
  }
  check(staleCommit>0&&staleRefund>0&&globalDenied>0&&Object.values(mutants).every(n=>n>0),"nonvacuous controls");
  return {scenarios,states,edges,denied,retired,reborn,staleCommit,staleRefund,globalDenied,mutants};
}
console.log(JSON.stringify(verify()));
