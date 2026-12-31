// Bounded SC model: admits new readers during writer drain and stale notification delivery.
// Fixed reader slots and non-reused tickets. Notification register/recheck/park modeled atomically.
// No weak-memory, actual scheduler, cancellation or unbounded progress proof.
function explore(N,limit,pubs,mutant="none") {
 const start={side:0,v:0,rep:[0,0],p:0,i:0,obs:-1,g:0,reg:0,pending:0,r:Array.from({length:N},()=>[0,-1,-1])};
 const nodes=[{s:start,parent:-1,op:"start"}],seen=new Set([JSON.stringify(start)]);let edges=0,arrivals=0,stale=0,done=0;
 for(let k=0;k<nodes.length;k++){
  const s=nodes[k].s,next=[];const add=(op,f)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push([op,t]);};
  for(let i=0;i<N;i++){
   const [ticket,side]=s.r[i];
   if(ticket%2===0&&ticket<limit)add("announce "+i,t=>{t.r[i]=[ticket+1,-1,-1];});
   if(ticket%2===1&&side===-1)add("acquire "+i,t=>{t.r[i][1]=t.side;t.r[i][2]=t.rep[t.side];});
   if(side>=0)add("release "+i,t=>{t.r[i]=[ticket+1,-1,-1];if(t.reg&&t.i===i&&ticket===t.obs&&mutant!=="drop_wake")t.pending=t.reg;});
  }
  if(s.p===0&&s.v<pubs)add("prepare",t=>{t.rep[1-t.side]=t.v+1;t.p=1;});
  if(s.p===1)add("publish",t=>{t.side=1-t.side;t.v++;t.p=2;t.i=0;t.obs=-1;});
  if(s.p===2){
   if(s.i===N)add("repair",t=>{t.rep[1-t.side]=t.v;t.p=0;t.i=0;t.obs=-1;});
   else add("observe "+s.i,t=>{t.obs=t.r[t.i][0];if(t.obs%2===0){t.i++;t.obs=-1;}else t.p=3;});
  }
  if(s.p===3)add("register",t=>{t.g++;t.reg=t.g;t.p=4;});
  const advance=t=>{t.reg=0;t.pending=0;t.i++;t.obs=-1;t.p=2;};
  if(s.p===4)add("recheck",t=>{if(t.r[t.i][0]!==t.obs&&mutant!=="skip_recheck")advance(t);else t.p=5;});
  if(s.p===5)add("park or consume",t=>{if(t.pending===t.reg)advance(t);else t.p=6;});
  if(s.p===6&&s.pending===s.reg)add("resume",advance);
  if(s.reg>1 && s.pending===0)add("deliver stale notification",t=>{if(mutant==="accept_stale")t.pending=t.reg;});
  if(s.p===0&&s.v===pubs)done++;
  for(const [op,t] of next){
   edges++;if(s.p>=2&&op.startsWith("announce"))arrivals++;if(op==="deliver stale notification")stale++;
   let bad=null;
   if(t.rep[t.side]!==t.v)bad="published value mismatch";
   if(t.p===0&&t.rep[0]!==t.rep[1])bad="replicas not repaired";
   if(t.r.some(([q,a,v])=>a>=0&&t.rep[a]!==v))bad="live snapshot modified";
   if(t.p===6&&t.r[t.i][0]!==t.obs&&t.pending!==t.reg)bad="lost wake";
   if(s.p>=4&&t.p===2&&t.i===s.i+1&&t.r[s.i][0]===s.obs)bad="advanced past live observed ticket";
   if(bad){let trace=[op];for(let j=k;j>=0;j=nodes[j].parent)trace.push(nodes[j].op);return {N,limit,pubs,mutant,states:nodes.length,edges,bad,trace:trace.reverse()};}
   const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);nodes.push({s:t,parent:k,op});if(nodes.length>350000)throw Error("state bound");}
  }
 }
 return {N,limit,pubs,mutant,states:nodes.length,edges,arrivals,stale,done};
}
function run(){const r=[[1,4,2],[2,4,1],[2,2,2]].map(a=>explore(...a));for(const x of r)if(x.bad||!x.done||!x.arrivals||!x.stale)throw Error(JSON.stringify(x));for(const m of ["drop_wake","skip_recheck","accept_stale"]){const x=explore(2,4,1,m);if(!x.bad)throw Error("mutant survived "+m);r.push(x);}return r;}
console.log(JSON.stringify(run(),null,2));
