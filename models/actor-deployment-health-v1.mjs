// HOST_MODEL: asynchronous eligibility changes and generation-pinned routing.
function verify(){
  // Serialized reference: two affinity buckets, two versions, at most one live request per key.
  // Desired routing is not eligibility; health and compatibility can change asynchronously.
  const initial={epoch:1,weight:0,ready:[true,false],compatible:[true,true],retained:[true,false],pins:[-1,-1]};
  const buckets=[50,5000], weights=[0,100,10000], key=JSON.stringify;
  const actions=[];
  for(let i=0;i<2;i++){for(const op of ["stage","unhealthy","healthy","invalidate","restore","retire","admit","settle"])actions.push({op,i});}
  for(let e=1;e<=3;e++)for(const w of weights)actions.push({op:"traffic",e,w});
  const assigned=(s,i)=>buckets[i]<s.weight?1:0;
  const eligible=(s,v)=>s.ready[v]&&s.compatible[v]&&s.retained[v];
  function step(s,a,m){
    const n={...s,ready:[...s.ready],compatible:[...s.compatible],retained:[...s.retained],pins:[...s.pins]};
    const i=a.i;
    switch(a.op){
    case "stage":if(s.retained[i])return null;n.retained[i]=true;n.ready[i]=true;break;
    case "unhealthy":if(!s.ready[i])return null;n.ready[i]=false;break;
    case "healthy":if(s.ready[i]||!s.retained[i])return null;n.ready[i]=true;break;
    case "invalidate":if(!s.compatible[i])return null;n.compatible[i]=false;break;
    case "restore":if(s.compatible[i])return null;n.compatible[i]=true;break;
    case "traffic":
      if(s.epoch===3||a.w===s.weight||(a.e!==s.epoch&&m!=="stale"))return null;
      if((a.w<10000&&!eligible(s,0))||(a.w>0&&!eligible(s,1)))return null;
      n.epoch++;n.weight=a.w;
      if(m==="rebind")for(let k=0;k<2;k++)if(n.pins[k]>=0)n.pins[k]=assigned(n,k);
      break;
    case "admit":{
      if(s.pins[i]>=0)return null;let v=assigned(s,i);
      if(!eligible(s,v)){
        if(m==="fallback"&&eligible(s,1-v))v=1-v;
        else if(m==="health"&&!s.ready[v]&&s.compatible[v]&&s.retained[v]){}
        else if(m==="compat"&&s.ready[v]&&!s.compatible[v]&&s.retained[v]){}
        else return null;
      }
      n.pins[i]=v;break;
    }
    case "settle":if(s.pins[i]<0)return null;n.pins[i]=-1;break;
    case "retire":
      if(!s.retained[i]||(i===0?s.weight<10000:s.weight>0)||(s.pins.includes(i)&&m!=="retire"))return null;
      n.retained[i]=false;n.ready[i]=false;break;
    default:throw Error(a.op);
    }
    return n;
  }
  function invariant(s,a,n){
    if(!weights.includes(n.weight)||n.epoch<s.epoch||n.epoch>3)return false;
    for(let v=0;v<2;v++)if(n.ready[v]&&!n.retained[v])return false;
    for(const p of n.pins)if(p>=0&&!n.retained[p])return false;
    if(a.op==="traffic"){
      if(a.e!==s.epoch||n.epoch!==s.epoch+1||n.weight!==a.w)return false;
      if((n.weight<10000&&!eligible(s,0))||(n.weight>0&&!eligible(s,1)))return false;
    }else if(n.epoch!==s.epoch||n.weight!==s.weight)return false;
    if(a.op==="admit"){
      const v=assigned(s,a.i);if(s.pins[a.i]!==-1||!eligible(s,v)||n.pins[a.i]!==v)return false;
    }else if(a.op==="settle"){
      if(s.pins[a.i]<0||n.pins[a.i]!==-1)return false;
    }
    for(let i=0;i<2;i++)if(!((a.op==="admit"||a.op==="settle")&&a.i===i)&&n.pins[i]!==s.pins[i])return false;
    if(a.op==="retire"&&s.pins.includes(a.i))return false;
    return true;
  }
  function explore(m){
    const seen=new Set([key(initial)]),q=[initial];let edges=0,accepted=0,blocked=0,liveRollback=0,healthGap=0;
    for(let j=0;j<q.length;j++)for(const a of actions){
      const s=q[j],n=step(s,a,m);edges++;
      if(!n){if(a.op==="admit"&&s.pins[a.i]===-1&&!eligible(s,assigned(s,a.i)))blocked++;continue;}
      if(!invariant(s,a,n))return {violation:a.op,states:seen.size,edges};
      accepted++;
      if(a.op==="traffic"&&s.weight>0&&n.weight===0&&s.pins.includes(1))liveRollback++;
      if(a.op==="unhealthy"&&((a.i===1&&s.weight>0)||(a.i===0&&s.weight<10000)))healthGap++;
      const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}
    }
    return {states:seen.size,edges,accepted,blocked,liveRollback,healthGap,violation:null};
  }
  const correct=explore(null);if(correct.violation||!correct.blocked||!correct.liveRollback||!correct.healthGap)throw Error(JSON.stringify(correct));
  const mutants={};for(const m of ["stale","health","compat","fallback","rebind","retire"]){mutants[m]=explore(m);if(!mutants[m].violation)throw Error("escaped "+m);}
  return {scope:"HOST_MODEL serialized; fixed bucket representatives, not hash distribution or concurrent runtime",correct,mutants};
}
console.log(JSON.stringify(verify(),null,2));
