// Research-only settlement refinement, complementary to research-async-mailbox-protocol-v1.mjs.
// Candidate: publish commits success; cancel/restart settle queued/running requests as abort; observation is independent of incarnation.
// CONTROL restart request gates DATA until application; no real scheduler, durable delivery, ownership or fairness theorem.
// Run: node scripts/research-mailbox-settlement-v2.mjs
function settlementModel(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const N=6,clients=2;
 const make=()=>({g:0,control:false,q:[],t:Array.from({length:N},()=>({phase:"unused",admitted:0,receipt:null,observed:0}))});
 const copy=s=>JSON.parse(JSON.stringify(s)),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const gen=i=>Math.floor(i/clients),pending=t=>["queued","running"].includes(t.phase),terminal=t=>t.phase==="terminal";
 const events=[{kind:"request_restart"},{kind:"apply_restart"}];
 for(let i=0;i<N;i++)for(const kind of ["send","receive","publish","cancel","observe"])events.push({kind,i});
 function close(t,i,outcome,reason){t.phase="terminal";t.receipt={ticket:i,outcome,reason};}
 function step(s,e,cap,limit,mutant="none"){
  const n=copy(s);
  if(e.kind==="request_restart"){if(s.control||s.g===limit-1)return null;n.control=true;return n;}
  if(e.kind==="apply_restart"){
   if(!s.control)return null;
   for(let i=0;i<N;i++){
    const t=n.t[i];
    if(pending(t)){if(mutant==="lost_abort")t.phase="terminal";else close(t,i,"abort","restart");}
    else if(terminal(t)&&mutant==="overwrite_terminal")close(t,i,"abort","restart");
   }
   n.q=[];n.control=false;n.g++;return n;
  }
  const i=e.i,t=n.t[i];
  if(e.kind==="observe"){
   if(!terminal(t)||!t.receipt||(t.observed!==0&&mutant!=="duplicate_observe"))return null;
   t.observed++;return n;
  }
  if(s.control&&mutant!=="data_before_control")return null;
  if(gen(i)!==s.g&&mutant!=="wrong_generation")return null;
  switch(e.kind){
   case "send":if(t.phase!=="unused"||s.q.length>=cap)return null;t.phase="queued";t.admitted++;n.q.push(i);if(mutant==="reverse_fifo")n.q.reverse();break;
   case "receive":if(t.phase!=="queued"||s.q[0]!==i)return null;n.q.shift();t.phase="running";break;
   case "publish":if(t.phase!=="running")return null;close(t,i,"success","published");break;
   case "cancel":if(!pending(t))return null;n.q=n.q.filter(x=>x!==i);close(t,i,"abort","cancel");break;
   default:throw Error("unknown event");
  }
  return n;
 }
 function invariant(s,cap,limit){
  if(s.g<0||s.g>=limit||s.q.length>cap||new Set(s.q).size!==s.q.length)return "queue/generation bounds";
  if(s.control&&s.g===limit-1)return "control at generation limit";
  let admitted=0,open=0,receipts=0;
  for(let i=0;i<N;i++){
   const t=s.t[i],g=gen(i);
   if(t.admitted!==(t.phase==="unused"?0:1))return "admission identity";
   admitted+=t.admitted;open+=Number(pending(t));receipts+=Number(t.receipt!==null);
   if((t.phase==="queued")!==s.q.includes(i))return "queue membership";
   if(pending(t)&&g!==s.g)return "pending ticket outside live generation";
   if(g>s.g&&t.admitted)return "future admission";
   if(terminal(t)!==(t.receipt!==null))return "missing or premature terminal receipt";
   if(t.receipt&&(t.receipt.ticket!==i||!((t.receipt.outcome==="success"&&t.receipt.reason==="published")||(t.receipt.outcome==="abort"&&["restart","cancel"].includes(t.receipt.reason)))))return "receipt identity/outcome";
   if(t.observed<0||t.observed>1||(!terminal(t)&&t.observed!==0))return "observation uniqueness";
  }
  if(admitted!==open+receipts)return "ticket conservation";
  return null;
 }
 function transitionInvariant(s,e,n){
  if(s.control&&!["apply_restart","observe"].includes(e.kind))return "CONTROL priority";
  if(e.kind==="send"&&!eq(n.q,[...s.q,e.i]))return "FIFO append";
  if(e.kind==="receive"&&!eq(n.q,s.q.slice(1)))return "FIFO removal";
  for(let i=0;i<N;i++){
   const a=s.t[i],b=n.t[i];
   if(a.receipt&&!eq(a.receipt,b.receipt))return "immutable terminal receipt";
   if(a.admitted>b.admitted)return "lost admission";
   if(e.kind==="apply_restart"&&pending(a)&&!(b.receipt?.outcome==="abort"&&b.receipt.reason==="restart"))return "restart settlement";
  }
  return null;
 }
 function explore(cap,mutant="none"){
  const limit=2,start=make(),key=s=>JSON.stringify(s),q=[{s:start,parent:-1,event:null}],seen=new Set([key(start)]);
  let edges=0,denied=0;const cover={full:0,oldObservation:0,cancelQueued:0,cancelRunning:0,restartPending:0,restartCommitted:0,controlBlocked:0};
  function witness(k,e){const path=[e];while(q[k].parent!==-1){path.push(q[k].event);k=q[k].parent;}return path.reverse();}
  for(let k=0;k<q.length;k++){
   const s=q[k].s;
   for(const e of events){
    const before=key(s),n=step(s,e,cap,limit,mutant);
    assert(key(s)===before,"input mutation");
    if(n===null){denied++;
     if(e.kind==="send"&&gen(e.i)===s.g&&!s.control&&s.t[e.i].phase==="unused"&&s.q.length===cap)cover.full++;
     if(s.control&&["send","receive","publish","cancel"].includes(e.kind))cover.controlBlocked++;
     continue;
    }
    edges++;
    const error=invariant(n,cap,limit)||transitionInvariant(s,e,n);
    if(error)return {error,path:witness(k,e)};
    if(e.kind==="observe"&&gen(e.i)<s.g)cover.oldObservation++;
    if(e.kind==="cancel"&&s.t[e.i].phase==="queued")cover.cancelQueued++;
    if(e.kind==="cancel"&&s.t[e.i].phase==="running")cover.cancelRunning++;
    if(e.kind==="apply_restart"&&s.t.some(pending))cover.restartPending++;
    if(e.kind==="apply_restart"&&s.t.some(t=>t.receipt?.outcome==="success"))cover.restartCommitted++;
    const id=key(n);
    if(!seen.has(id)){assert(q.length<100000,"state budget exceeded");seen.add(id);q.push({s:n,parent:k,event:e});}
   }
  }
  for(const [k,v] of Object.entries(cover))if(k!=="full"||cap===1)assert(v>0,"missing coverage "+k);
  return {capacity:cap,states:q.length,edges,denied,cover};
 }
 const positive=[explore(1),explore(2)],mutants={};
 for(const m of ["lost_abort","overwrite_terminal","duplicate_observe","data_before_control","wrong_generation","reverse_fifo"]){
  const r=explore(2,m);assert(r.error&&r.path.length,"undetected "+m);mutants[m]=r;
 }
 let s=make();const trace=[["send",0],["receive",0],["publish",0],["send",1],["request_restart"],["apply_restart"],["send",2],["receive",2],["request_restart"],["apply_restart"],["send",4],["receive",4],["publish",4],["observe",0],["observe",1],["observe",2],["observe",4]];
 for(const [kind,i] of trace){const e={kind,i},n=step(s,e,2,3);assert(n&&!invariant(n,2,3)&&!transitionInvariant(s,e,n),"repeated restart trace "+kind);s=n;}
 assert(s.g===2&&s.t[0].receipt.outcome==="success"&&s.t[1].receipt.reason==="restart"&&s.t[2].receipt.reason==="restart"&&s.t[4].receipt.outcome==="success","three-incarnation outcome");
 for(const i of [0,1,2,4])assert(s.t[i].observed===1,"receipt observation");
 for(const e of [{kind:"publish",i:2},{kind:"send",i:3},{kind:"observe",i:0},{kind:"request_restart"}])assert(step(s,e,2,3)===null,"late replay accepted");
 return {positive,mutants,repeatedRestart:{steps:trace.length,lateRejections:4,incarnations:3},scope:"exhaustive two clients, one ticket each per incarnation, two incarnations; targeted three-incarnation trace; abstract model only"};
}
console.log(JSON.stringify(settlementModel(), null, 2));
