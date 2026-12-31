function verifySelectJoin() {
  // Bounded serialized reference, not a production runtime or liveness proof.
  // Three arm identities, two generations, no generation wrap. Cancellation
  // before commit wins; post-commit cancellation cannot replace the winner.
  // Each participant must retire before normal result publication or reuse.
  const fresh=g=>({g,winner:-1,retired:0,cancelled:false,published:-1});
  const actions=[];
  for(const g of [0,1]){
    for(const op of ["win","retire"]) for(let arm=0;arm<3;arm++) actions.push({g,op,arm});
    for(const op of ["publish","cancel"])actions.push({g,op});
  }
  actions.push({op:"reset"});
  function step(s,a,m=0){
    const t={...s};
    if(a.op==="reset"){
      if(s.g===0 && (s.retired===7||m===5) && (s.cancelled||s.published!==-1))return fresh(1);
      return t;
    }
    if(a.g!==s.g&&m!==4)return t;
    if(a.op==="win"){
      if(!s.cancelled && s.published===-1 && (s.winner===-1||m===1) && !(s.retired&(1<<a.arm)))t.winner=a.arm;
    }else if(a.op==="retire"){
      if(s.cancelled||s.winner!==-1)t.retired|=1<<a.arm;
    }else if(a.op==="cancel"){
      if(s.winner===-1&&s.published===-1)t.cancelled=true;
    }else if(a.op==="publish"){
      if(!s.cancelled&&s.winner!==-1&&s.published===-1&&(s.retired===7||m===2))t.published=m===3?(s.winner+1)%3:s.winner;
    }
    return t;
  }
  const key=s=>JSON.stringify(s);
  function violation(s,a,t){
    if(a.op!=="reset"&&a.g!==s.g)return key(s)!==key(t);
    if(t.g!==s.g)return a.op!=="reset"||t.g!==s.g+1||s.retired!==7||
      !(s.cancelled||s.published!==-1)||key(t)!==key(fresh(t.g));
    return (s.winner!==-1&&t.winner!==s.winner)||
      (s.published!==-1&&t.published!==s.published)||
      (t.published!==-1&&(t.winner!==t.published||t.retired!==7||t.cancelled))||
      (s.cancelled&&!t.cancelled)||(s.retired&~t.retired)!==0||
      (t.cancelled&&t.winner!==-1);
  }
  const initial=fresh(0), seen=new Map([[key(initial),[]]]), queue=[initial];
  let edges=0,stale=0,publishedStates=0,cancelledStates=0,resets=0;
  const mutants=[null,null,null,null,null];
  for(let i=0;i<queue.length;i++){
    const s=queue[i],prefix=seen.get(key(s));
    if(s.published!==-1)publishedStates++;
    if(s.cancelled)cancelledStates++;
    for(const a of actions){
      edges++;
      if(a.op!=="reset"&&a.g!==s.g)stale++;
      const t=step(s,a);
      if(t.g!==s.g)resets++;
      if(violation(s,a,t))throw Error("baseline invariant "+JSON.stringify({s,a,t}));
      for(let m=1;m<=5;m++){
        const u=step(s,a,m);
        if(mutants[m-1]===null&&violation(s,a,u))mutants[m-1]=[...prefix,a];
      }
      if(!seen.has(key(t))){seen.set(key(t),[...prefix,a]);queue.push(t);}
    }
  }
  if(seen.size!==72||edges!==1224||stale!==576||publishedStates!==6||cancelledStates!==16||resets!==4||mutants.some(x=>x===null))throw Error("missing coverage");
  return {states:seen.size,edges,stale,publishedStates,cancelledStates,resets,mutants};
}
console.log(JSON.stringify(verifySelectJoin()));
