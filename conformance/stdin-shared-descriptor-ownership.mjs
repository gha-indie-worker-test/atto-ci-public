// Bounded serialized shared descriptor model. Logical lease, demand carrier
// and physical ticket are independently owned. One-shot cancellation releases
// the lease, stream cancellation retains it. Physical completion is descriptor
// owned and may arrive after a mode handoff. No weak-memory/liveness claim.
function explore(maxOps,maxPhysical,mutant=""){
 const key=JSON.stringify,copy=s=>JSON.parse(key(s));
 const initial={mode:0,wait:null,op:0,physical:0,ticket:0,staged:[],produced:[],consumed:[],eof:false};
 const queue=[initial],seen=new Map([[key(initial),null]]);
 let edges=0,handoffs=0,late=0,stale=0,blocks=0,readCancel=0,streamCancel=0,readCommit=0,streamCommit=0;
 const clear=t=>{t.wait=null;};
 const abandon=t=>{const w=t.wait;w.abandoned=true;
  if(w.mode===1||mutant==="drop-stream-lease")t.mode=0;
  if(w.retired||mutant==="early-carrier-release")clear(t);
 };
 function fail(s,event,error){let trace=[event],k=key(s);while(seen.get(k)){let p=seen.get(k);trace.push(p.event);k=p.prev;}return {error,trace:trace.reverse()};}
 for(let at=0;at<queue.length;at++){
  const s=queue[at],next=[];
  const add=(event,fn)=>{let t=copy(s);fn(t);next.push({event,t});};
  if(s.wait===null&&s.mode===0)add("open stream",t=>{t.mode=2;});
  if(s.op<maxOps){
   if(s.wait===null&&(s.mode===0||mutant==="overlap-admission"))
    add("begin read",t=>{t.mode=1;t.wait={id:++t.op,mode:1,retired:false,abandoned:false};});
   if(s.wait===null&&s.mode===2)add("next stream",t=>{t.wait={id:++t.op,mode:2,retired:false,abandoned:false};});
  }
  if(s.wait){
   const w=s.wait;
   if(!w.retired)add("retire "+w.id,t=>{t.wait.retired=true;if(t.wait.abandoned)clear(t);});
   if(!w.abandoned)add("abandon "+w.id,abandon);
   if(!w.abandoned&&w.retired&&(s.staged.length||s.eof))
    add("dispatch "+w.id,t=>{
     if(t.staged.length)t.consumed.push(t.staged.shift());
     if(w.mode===1&&mutant!=="retain-read-lease"||!s.staged.length&&s.eof)t.mode=0;
     clear(t);
    });
   if(!w.abandoned&&!s.staged.length&&!s.eof&&s.ticket<maxPhysical&&(!s.physical||mutant==="double-physical"))
    add("start physical",t=>{t.physical=++t.ticket;});
  }
  if(s.mode===2)add("close stream",t=>{t.mode=0;if(t.wait){t.wait.abandoned=true;if(t.wait.retired)clear(t);}});
  if(s.physical){
   add("complete record "+s.physical,t=>{
    t.produced.push(s.physical);
    if(mutant!=="drop-late-input"||t.wait&&!t.wait.abandoned)t.staged.push(s.physical);
    t.physical=0;
   });
   add("complete EOF "+s.physical,t=>{t.physical=0;t.eof=true;});
  }
  for(let id=1;id<=s.op;id++)if(s.wait?.id!==id||s.wait.abandoned){
   add("stale dispatch "+id,t=>{
    if(mutant==="stale-dispatch"&&t.staged.length)t.consumed.push(t.staged.shift());
   });
  }
  if(s.wait?.abandoned&&!s.wait.retired)blocks++;
  for(const {event,t} of next){
   edges++;let error;
   if(key([...t.consumed,...t.staged])!==key(t.produced))error="descriptor input lost, duplicated or reordered";
   if(t.wait&&!t.wait.abandoned&&t.mode!==t.wait.mode)error="active demand without matching lease";
   if(t.mode===1&&(!t.wait||t.wait.abandoned))error="one-shot lease leaked";
   if(t.wait?.abandoned&&t.wait.retired)error="retired abandoned carrier retained";
   if(event==="begin read"&&(s.mode||s.wait))error="overlapping descriptor admission";
   if(event==="start physical"&&s.physical)error="overlapping physical operation";
   if(event.startsWith("abandon")){
    if(s.wait.mode===1)readCancel++;else streamCancel++;
    if(s.wait.mode===2&&t.mode!==2)error="stream lease surrendered";
    if(!s.wait.retired&&t.wait?.id!==s.wait.id)error="carrier fence released prematurely";
    if(s.physical!==t.physical)error="physical authority surrendered";
   }
   if(event.startsWith("dispatch ")){
    if(s.wait.mode===1){readCommit++;if(t.mode!==0)error="one-shot lease retained after commit";}
    else streamCommit++;
   }
   if(event.startsWith("complete")&&(!s.wait||s.wait.abandoned))late++;
   if((event==="open stream"||event==="begin read")&&s.physical)handoffs++;
   if(event.startsWith("stale")){stale++;if(key(s)!==key(t))error="stale notification changed state";}
   if(error)return fail(s,event,error);
   let k=key(t);if(!seen.has(k)){seen.set(k,{prev:key(s),event});queue.push(t);}
  }
 }
 return {maxOps,maxPhysical,states:queue.length,edges,handoffs,late,stale,blocks,readCancel,streamCancel,readCommit,streamCommit};
}
const profiles=[[2,1],[3,2],[4,2]].map(([o,p])=>explore(o,p));
for(const p of profiles)if(p.error||!p.handoffs||!p.late||!p.stale||!p.blocks||!p.readCancel||!p.streamCancel||!p.readCommit||!p.streamCommit)throw Error(JSON.stringify(p));
const controls=["overlap-admission","early-carrier-release","drop-late-input","drop-stream-lease","retain-read-lease","double-physical","stale-dispatch"].map(mutant=>({mutant,...explore(3,2,mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected "+c.mutant);
console.log(JSON.stringify({profiles,controls},null,2));
