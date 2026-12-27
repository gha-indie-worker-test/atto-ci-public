// HOST_ONLY finite shared ledger reference; no physical cleanup callbacks or concurrency refinement.
function verify(){
  const limit=2,capacity=2;
  function explore(maxEpoch,mut="correct"){
    const initial={epoch:0,next:1,bus:[{open:true,sub:0,queued:0},{open:true,sub:0,queued:0}],slots:0,bytes:0};
    const q=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0,sweeps=0,closed=0,denials=0;
    for(let i=0;i<q.length;i++){
      const {s,t}=q[i];
      function add(a,label,invalid=false){
        edges++;
        if(invalid||a.slots!==a.bus.filter(b=>b.sub!==0).length||a.bytes!==a.bus.reduce((n,b)=>n+b.queued,0)||a.slots<0||a.slots>limit||a.bytes<0||a.bytes>capacity||a.bus.some(b=>(!b.open&&b.sub!==0)||(!b.sub&&b.queued)))return {violation:true,trace:[...t,label],before:s,after:a};
        const k=JSON.stringify(a);if(!seen.has(k)){seen.add(k);q.push({s:a,t:[...t,label]});}return null;
      }
      function replace(j,b,ds,db){return {...s,bus:s.bus.map((x,k)=>k===j?b:x),slots:s.slots+ds,bytes:s.bytes+db};}
      let bad;
      if(!s.epoch&&s.next<=maxEpoch){if((bad=add({...s,epoch:s.next,next:s.next+1},"join")))return bad;}
      if(s.epoch){if((bad=add({...s,epoch:0},"leave")))return bad;}
      for(let j=0;j<2;j++){
        const b=s.bus[j],other=1-j;
        if(!b.open)continue;
        if(s.epoch&&!b.sub){if(s.slots<limit){if((bad=add(replace(j,{...b,sub:s.epoch},1,0),"subscribe "+j)))return bad;}else denials++;}
        if(s.epoch&&b.sub===s.epoch){if(!b.queued&&s.bytes<capacity){if((bad=add(replace(j,{...b,queued:1},0,1),"publish "+j)))return bad;}if(b.queued){if((bad=add(replace(j,{...b,queued:0},0,-1),"read "+j)))return bad;}}
        sweeps++;
        if(b.sub&&(b.sub!==s.epoch||mut==="drop-live")){
          const clear=mut==="wrong-owner"?other:j;
          let a=replace(clear,{...s.bus[clear],sub:0,queued:0},mut==="leak-slot"?0:mut==="double-release"?-2:-1,-b.queued);
          if((bad=add(a,"sweep "+j,clear!==j||b.sub===s.epoch||JSON.stringify(a.bus[other])!==JSON.stringify(s.bus[other]))))return bad;
        }else if((bad=add(s,"sweep no-op "+j)))return bad;
        closed++;
        if((bad=add(replace(j,{open:false,sub:0,queued:0},b.sub?-1:0,-b.queued),"drop bus "+j)))return bad;
      }
    }
    return {violation:false,states:seen.size,edges,sweeps,closed,denials};
  }
  const configs=[1,2,3,4].map(n=>({epochs:n,...explore(n)}));
  if(configs.some(x=>x.violation))throw Error("invariant failure");
  const controls=["drop-live","wrong-owner","leak-slot","double-release"].map(m=>({mutation:m,...explore(2,m)}));
  if(controls.some(x=>!x.violation))throw Error("missing negative control");
  const totals=Object.fromEntries(["states","edges","sweeps","closed","denials"].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
  return {configs,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
