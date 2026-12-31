// HOST_ONLY finite independent owner epochs and shared slot/byte caps. No native refinement.
function verify(){
  function explore(epochs,cap,byteCap,mut="correct"){
    const initial={owners:[0,1].map(()=>({live:0,next:1,sub:0,queued:0,open:true})),slots:0,bytes:0};
    const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
    let edges=0,sweeps=0,drops=0,slotDenials=0,byteDenials=0,livePreserved=0;
    for(let i=0;i<q.length;i++){
      const {s,trace}=q[i];
      function add(t,action,bad=false){
        edges++;
        const slots=t.owners.filter(o=>o.sub!==0).length;
        const bytes=t.owners.reduce((a,o)=>a+o.queued,0);
        if(bad||slots!==t.slots||bytes!==t.bytes||slots>cap||bytes>byteCap||
          t.owners.some(o=>(!o.open&&(o.sub!==0||o.live!==0))||(o.sub===0&&o.queued!==0)))
          return {violation:true,trace:[...trace,action],before:s,after:t};
        const k=JSON.stringify(t);
        if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,action]});}
        return null;
      }
      function change(j,o,ds=0,db=0){return {...s,owners:s.owners.map((x,k)=>j===k?o:x),slots:s.slots+ds,bytes:s.bytes+db};}
      let bad;
      for(let j=0;j<2;j++){
        const o=s.owners[j],other=s.owners[1-j];
        if(!o.open)continue;
        if(!o.live&&o.next<=epochs)if((bad=add(change(j,{...o,live:o.next,next:o.next+1}),"join "+j)))return bad;
        if(o.live)if((bad=add(change(j,{...o,live:0}),"leave "+j)))return bad;
        if(o.live&&!o.sub){
          if(s.slots<cap||mut==="ignore-slot-cap"){
            if((bad=add(change(j,{...o,sub:o.live},1),"subscribe "+j)))return bad;
          }else slotDenials++;
        }
        if(o.live&&o.sub===o.live){
          if(!o.queued){
            if(s.bytes<byteCap||mut==="ignore-byte-cap"){
              if((bad=add(change(j,{...o,queued:1},0,1),"publish "+j)))return bad;
            }else byteDenials++;
          }else if((bad=add(change(j,{...o,queued:0},0,-1),"read "+j)))return bad;
        }
        sweeps++;
        if(o.sub&&(o.sub!==o.live||mut==="remove-live")){
          const k=mut==="wrong-owner"?1-j:j;
          const a=change(k,{...s.owners[k],sub:0,queued:0},mut==="leak-slot"?0:-1,-o.queued);
          if(other.live&&other.sub===other.live)livePreserved++;
          if((bad=add(a,"sweep "+j,k!==j||o.sub===o.live||JSON.stringify(a.owners[1-j])!==JSON.stringify(other))))return bad;
        }else if((bad=add(s,"sweep no-op "+j)))return bad;
        drops++;
        if((bad=add(change(j,{...o,open:false,live:0,sub:0,queued:0},o.sub?-1:0,-o.queued),"destroy "+j)))return bad;
      }
    }
    return {violation:false,states:seen.size,edges,sweeps,drops,slotDenials,byteDenials,livePreserved};
  }
  const configs=[];
  for(let e=1;e<=3;e++)for(let s=1;s<=2;s++)for(let b=1;b<=2;b++)configs.push({epochs:e,slots:s,bytes:b,...explore(e,s,b)});
  if(configs.some(x=>x.violation))throw Error("invariant violated");
  const controls=["ignore-slot-cap","ignore-byte-cap","remove-live","wrong-owner","leak-slot"].map(m=>({mutation:m,...explore(2,m==="ignore-byte-cap"?2:1,1,m)}));
  if(controls.some(x=>!x.violation))throw Error("mutation escaped");
  const totals=Object.fromEntries(["states","edges","sweeps","drops","slotDenials","byteDenials","livePreserved"].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
  if(!totals.slotDenials||!totals.byteDenials||!totals.livePreserved)throw Error("vacuous coverage");
  return {configurations:configs.length,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
