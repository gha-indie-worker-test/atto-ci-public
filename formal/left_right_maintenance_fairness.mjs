function verifyMaintenanceFairness(){
  // Source-refinement check for Forge #1199 service_metadata_maintenance.
  // Stable target registration, arbitrary churn of other registrations before
  // every driver invocation. No wall-clock or repair-completion guarantee.
  const N=4;
  function step(cursor,mask,mode){
    if(mode==="reset_cursor")cursor=0;
    for(let n=0;n<N;n++){
      const i=cursor;cursor=(i+1)%N;
      if(mask&(1<<i))return {cursor:mode==="sticky_cursor"?i:cursor,served:i};
    }
    return {cursor,served:-1};
  }
  function explore(mode){
    let edges=0,states=0,maxDelay=0,empty=0;
    for(let target=0;target<N;target++)for(let initial=0;initial<N;initial++){
      const q=[{cursor:initial,delay:0,trace:[]}],seen=new Set([initial+":0"]);
      for(let k=0;k<q.length;k++){
        const s=q[k];states++;
        for(let mask=0;mask<(1<<N);mask++){
          if(!(mask&(1<<target)))continue;
          const r=step(s.cursor,mask,mode),delay=s.delay+1;edges++;
          const trace=s.trace.concat([{cursor:s.cursor,mask,served:r.served,next:r.cursor}]);
          if(r.served===target){maxDelay=Math.max(maxDelay,delay);continue;}
          if(delay>=N)return {mode,bad:"stable registration not serviced within capacity",target,initial,trace,states,edges};
          const key=r.cursor+":"+delay;
          if(!seen.has(key)){seen.add(key);q.push({cursor:r.cursor,delay,trace});}
        }
      }
    }
    for(let i=0;i<N;i++){const r=step(i,0,mode);if(r.served!==-1||r.cursor!==i)return {mode,bad:"empty scan changes cursor",i};empty++;}
    return {mode,states,edges,maxDelay,empty};
  }
  const baseline=explore("none"),controls=["reset_cursor","sticky_cursor"].map(explore);
  if(baseline.bad||baseline.maxDelay!==N||baseline.empty!==N||controls.some(x=>!x.bad))throw Error(JSON.stringify({baseline,controls}));
  return {baseline,controls};
}
console.log(JSON.stringify(verifyMaintenanceFairness(),null,2));
