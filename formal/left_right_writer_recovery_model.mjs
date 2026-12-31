// Bounded SC abstract model: two writers, exclusive writer capability, pre-publication rollback,
// post-publication cancellation requires completion of reader drain and replay. No failure recovery
// implementation or liveness/weak-memory proof. Run with node.
function explore(N,limit,mutant="none"){
 const start={active:0,ver:0,rep:[0,0],owner:-1,phase:0,scan:0,obs:-1,done:[0,0],r:Array.from({length:N},()=>({p:0,t:0,side:-1,v:-1}))};
 const nodes=[{s:start,parent:-1,op:"initial"}],seen=new Set([JSON.stringify(start)]);let edges=0,abortEdges=0,finishEdges=0;
 for(let k=0;k<nodes.length;k++){
  const s=nodes[k].s,next=[];
  const add=(op,f)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push([op,t]);};
  for(let i=0;i<N;i++){
   const r=s.r[i];
   if(r.p===0&&r.t<4)add("r"+i+" announce",t=>{t.r[i].p=1;t.r[i].t++;});
   if(r.p===1)add("r"+i+" acquire",t=>{const q=t.r[i];q.p=2;q.side=t.active;q.v=t.rep[t.active];});
   if(r.p===2)add("r"+i+" release",t=>{const q=t.r[i];q.p=0;q.t++;q.side=-1;q.v=-1;});
  }
  for(let w=0;w<2;w++)if((s.owner===-1||mutant==="steal_writer")&&s.done[w]<limit&&s.owner!==w)add("w"+w+" admit",t=>{t.owner=w;t.phase=1;t.rep[1-t.active]=t.ver+1;t.scan=0;t.obs=-1;});
  if(s.phase===1){
   add("publish",t=>{t.ver++;t.active=1-t.active;t.phase=2;});
   add("abort before publication",t=>{t.rep[1-t.active]=t.ver;t.done[t.owner]++;t.owner=-1;t.phase=0;});
  }
  if(s.phase===2)add("cancel published writer",t=>{if(mutant==="abandon_published"){t.done[t.owner]++;t.owner=-1;t.phase=0;}else t.phase=3;});
  if(s.phase===2||s.phase===3){
   if(s.scan===N)add("replay and retire",t=>{t.rep[1-t.active]=t.ver;t.done[t.owner]++;t.owner=-1;t.phase=0;t.scan=0;t.obs=-1;});
   else if(s.obs===-1)add("observe r"+s.scan,t=>{t.obs=t.r[t.scan].t;});
   else if(s.obs%2===0||s.obs!==s.r[s.scan].t)add("drain r"+s.scan,t=>{t.scan++;t.obs=-1;});
  }
  for(const [op,t] of next){
   edges++; if(op.startsWith("abort"))abortEdges++;if(op==="replay and retire")finishEdges++;
   let bad=null;
   if(s.owner!==-1&&t.owner!==-1&&s.owner!==t.owner)bad="writer ownership stolen";
   if(t.rep[t.active]!==t.ver)bad="published version mismatch";
   if(t.owner===-1&&(t.phase!==0||t.rep[0]!==t.rep[1]))bad="writer retired before replica repair";
   for(const q of t.r)if(q.p===2&&t.rep[q.side]!==q.v)bad="live snapshot mutated";
   if(bad){const trace=[op];for(let j=k;j>=0;j=nodes[j].parent)trace.push(nodes[j].op);return {N,limit,mutant,states:nodes.length,edges,bad,trace:trace.reverse()};}
   const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);nodes.push({s:t,parent:k,op});if(nodes.length>300000)throw Error("bound exceeded");}
  }
 }
 return {N,limit,mutant,states:nodes.length,edges,abortEdges,finishEdges};
}
function run(){const results=[[1,1],[2,1],[1,2]].map(a=>explore(...a));for(const r of results)if(r.bad||!r.abortEdges||!r.finishEdges)throw Error(JSON.stringify(r));for(const m of ["steal_writer","abandon_published"]){const r=explore(1,1,m);if(!r.bad)throw Error("mutant survived "+m);results.push(r);}return results;}
console.log(JSON.stringify(run(),null,2));
