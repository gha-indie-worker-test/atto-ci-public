// HOST_ONLY finite abstract ranked-channel and fence-gate model. Not a .NET memory-model or liveness proof.
import {test} from 'node:test';
function verifyStopLockOrder(){
  // Abstract two distinct channel locks and a fence gate. Owner A and B
  // contend on same channels, acquire in rank order, and each has one credit.
  // STOP closes the corresponding generation while not holding channel locks.
  const initial={lock:[-1,-1],gate:-1,queue:3,stopped:[false,false],
    phase:[0,0],credit:[1,1],commits:[0,0],leases:[false,false]};
  const actions=["claim","lock0","lock1","enterGate","commit","releaseGate","unlock1","unlock0","publish","retire","stop","produce"];
  function step(s,i,a,m){
    const n={lock:[...s.lock],gate:s.gate,queue:s.queue,stopped:[...s.stopped],phase:[...s.phase],
      credit:[...s.credit],commits:[...s.commits],leases:[...s.leases]};
    let committed=false; const p=s.phase[i];
    if(a==="claim"&&p===0&&!s.stopped[i]&&s.credit[i]){n.phase[i]=1;n.leases[i]=true;}
    else if(a==="lock0"&&p===1&&s.lock[0]===-1){n.lock[0]=i;n.phase[i]=2;}
    else if(a==="lock1"&&p===2&&s.lock[1]===-1){n.lock[1]=i;n.phase[i]=3;}
    else if(a==="enterGate"&&p===3&&s.gate===-1){n.gate=i;n.phase[i]=4;}
    else if(a==="commit"&&p===4&&s.gate===i){
      if((!s.stopped[i]||m==="ignore_stop")&&s.queue===3&&s.credit[i]){
        n.queue=m==="partial"?1:0;n.credit[i]=0;n.commits[i]++;committed=true;
      }
      n.phase[i]=5;
    }else if(a==="releaseGate"&&p===5){n.gate=-1;n.phase[i]=6;}
    else if(a==="unlock1"&&p===6){n.lock[1]=-1;n.phase[i]=7;}
    else if(a==="unlock0"&&p===7){n.lock[0]=-1;n.phase[i]=8;}
    else if(a==="publish"&&p===8)n.phase[i]=9;
    else if(a==="retire"&&p===9){n.phase[i]=0;n.leases[i]=false;}
    else if(a==="stop"&&s.gate===-1&&!s.stopped[i]){
      n.stopped[i]=true;if(m==="early_retire")n.leases[i]=false;
    }else if(a==="produce"&&s.lock.every(x=>x===-1))n.queue=3;
    return {n,committed};
  }
  function check(s,n,i,a,committed){
    if(committed&&(s.stopped[i]||s.queue!==3||s.gate!==i||s.lock.some(x=>x!==i)||n.queue!==0||!s.leases[i]))return "invalid group commit";
    for(let j=0;j<2;j++){
      if(n.credit[j]+n.commits[j]!==1)return "credit conservation";
      if(n.phase[j]!==0&&!n.leases[j])return "physical lease lost before publication returned";
      if(n.phase[j]===0&&n.leases[j])return "leaked lease";
      if(n.phase[j]>=8&&n.lock.includes(j))return "publication retains channel lock";
      if(n.phase[j]>=6&&n.gate===j)return "publication retains fence gate";
      if(j!==i&&(s.credit[j]!==n.credit[j]||s.commits[j]!==n.commits[j]))return "loser charged";
    }
    if(!committed&&a!=="produce"&&n.queue!==s.queue)return "noncommit changed queue";
    return null;
  }
  function explore(m){
    const q=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0;
    for(let k=0;k<q.length;k++){const {s,t}=q[k];for(let i=0;i<2;i++)for(const a of actions){
      edges++;const {n,committed}=step(s,i,a,m),error=check(s,n,i,a,committed);
      if(error)return {states:seen.size,edges,error,trace:[...t,`${i}:${a}`]};
      const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push({s:n,t:[...t,`${i}:${a}`]});}
    }}
    return {states:seen.size,edges,frontier:0};
  }
  const good=explore("none");if(good.error)throw Error(JSON.stringify(good));
  const mutants={};for(const m of ["ignore_stop","partial","early_retire"]){mutants[m]=explore(m);if(!mutants[m].error)throw Error("undetected "+m);}
  return {good,mutants};
}

test('ranked channel locks and STOP commit gate',()=>console.log(JSON.stringify(verifyStopLockOrder())));
