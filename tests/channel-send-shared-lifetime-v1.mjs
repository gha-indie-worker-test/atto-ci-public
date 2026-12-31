// Abstract shared-owner ledger. Not a guest allocator or concurrency proof.
function sharedChannelModel(){
  // One frozen region, one source strong handle, two independent send tickets.
  // Weak references do not own storage; explicit region retirement blocks new access.
  const start={source:true,retired:false,refs:1,freed:0,arms:["empty","empty"],retains:[0,0],commits:[0,0],reads:[0,0],badRead:false};
  const events=["retain","commit","cancel","receive","read","drop","dropSource","retire"];
  const live=p=>["pending","queued","receiver"].includes(p);
  function step(s,i,e,fault=""){
    const n={...s,arms:[...s.arms],retains:[...s.retains],commits:[...s.commits],reads:[...s.reads]};
    const p=n.arms[i];
    const release=()=>{n.refs--;if(n.refs===0)n.freed++;};
    if(e==="retain"&&p==="empty"&&n.source&&!n.retired&&n.refs>0){
      n.arms[i]="pending";n.retains[i]++;if(fault!=="missing-retain")n.refs++;
    }else if(e==="commit"&&p==="pending"&&!n.retired){n.arms[i]="queued";n.commits[i]++;}
    else if(e==="cancel"&&p==="pending"){n.arms[i]="done";release();}
    else if(e==="receive"&&p==="queued"){n.arms[i]="receiver";if(fault==="receive-retain")n.refs++;}
    else if(e==="read"&&p==="receiver"&&n.reads[i]===0&&(!n.retired||fault==="read-retired")){
      n.reads[i]++;if(n.retired||n.freed)n.badRead=true;
    }else if(e==="drop"&&["receiver","queued"].includes(p)){n.arms[i]="done";release();}
    else if(e==="dropSource"&&n.source){n.source=false;release();if(fault==="premature-free"&&n.refs>0)n.freed++;}
    else if(e==="retire"){n.retired=true;}
    else if(e==="retain"&&fault==="retain-after-retire"&&p==="empty"&&n.source&&n.retired){n.arms[i]="pending";n.refs++;n.retains[i]++;n.badRead=true;}
    return n;
  }
  function valid(s){
    const owners=Number(s.source)+s.arms.filter(live).length;
    return s.refs===owners&&s.refs>=0&&s.freed===Number(owners===0)&&!s.badRead&&
      s.arms.every((p,i)=>s.retains[i]<=1&&s.commits[i]<=1&&s.reads[i]<=1&&
        (p==="empty"?s.retains[i]===0:s.retains[i]===1)&&
        (["queued","receiver"].includes(p)?s.commits[i]===1:true));
  }
  function explore(fault=""){
    const queue=[start],seen=new Set([JSON.stringify(start)]);let edges=0;
    for(let j=0;j<queue.length;j++)for(let i=0;i<2;i++)for(const e of events){
      const n=step(queue[j],i,e,fault);edges++;
      if(!valid(n))return {violation:true,event:e,arm:i,edges};
      const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n);}
    }
    return {violation:false,states:queue.length,edges};
  }
  const normal=explore();if(normal.violation)throw Error("invariant violated");
  const faults=["missing-retain","receive-retain","premature-free","read-retired","retain-after-retire"].map(fault=>({fault,...explore(fault)}));
  if(faults.some(f=>!f.violation))throw Error("negative control missed");
  let s=start;for(const [i,e] of [[0,"retain"],[1,"retain"],[0,"commit"],[1,"cancel"],[0,"dropSource"],[0,"receive"],[0,"read"],[0,"drop"]])s=step(s,i,e);
  if(s.freed!==1||s.refs!==0||s.reads[0]!==1)throw Error("independent lifetime regression");
  return {normal,faults,scope:"bounded reference-count ledger for one frozen region, two send tickets; no allocator, atomics, runtime or guest proof"};
}
console.log(JSON.stringify(sharedChannelModel(),null,2));
