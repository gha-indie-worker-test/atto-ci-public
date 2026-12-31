// Research composition of existing #398 ownership rules and supervisor pre-fence permit model (Java #1531).
// Not a new language contract. Explicit take only; no implicit moves, shared handles, or physical runtime authority.
// A pre-fence permit may commit after fencing; restart waits for escrow settlement, lease retirement and destruction.
// Recovered ownership is a fresh result, not the consumed source variable. No fairness or native atomicity proof.
// Run: node scripts/research-mailbox-ownership-composition-v1.mjs
function escrowComposition(){
 const assert=(x,m)=>{if(!x)throw Error(m)},clone=s=>JSON.parse(JSON.stringify(s)),key=s=>JSON.stringify(s);
 const initial=()=>({fenced:false,restarted:false,q:[],t:[0,1].map(()=>({loc:"source",permit:false,committed:false,lease:false,drop:0,receipt:null}))});
 const ops=["prepare","permit","commit","reject","receive","lease","release","complete","abort","destroy"];
 const events=[{op:"fence"},{op:"restart"}];for(let i=0;i<2;i++)for(const op of ops)events.push({op,i});
 const retiring=t=>t.loc==="retiring",live=t=>["escrow","queue","receiver","retiring"].includes(t.loc);
 function step(s,e,cap,m="none"){
  const n=clone(s);
  if(e.op==="fence"){if(s.fenced||s.restarted)return null;n.fenced=true;return n;}
  if(e.op==="restart"){
   if(!s.fenced||s.restarted)return null;
   if(s.t.some(t=>live(t)&&!(m==="early_restart"&&retiring(t))))return null;
   n.restarted=true;return n;
  }
  const i=e.i,t=n.t[i];
  switch(e.op){
   case "prepare":if(s.fenced||t.loc!=="source")return null;t.loc="escrow";break;
   case "permit":if((s.fenced&&m!=="post_fence_permit")||t.loc!=="escrow"||t.permit)return null;t.permit=true;break;
   case "commit":if(t.loc!=="escrow"||!t.permit||s.q.length===cap)return null;t.permit=false;t.committed=true;t.loc="queue";n.q.push(i);break;
   case "reject":if(t.loc!=="escrow")return null;t.permit=false;t.loc=m==="resurrect_source"?"source":"recovered";t.receipt="recovered";break;
   case "receive":if(s.fenced||t.loc!=="queue"||s.q[0]!==i)return null;n.q.shift();t.loc="receiver";break;
   case "lease":if(s.fenced||t.loc!=="receiver"||t.lease)return null;t.lease=true;break;
   case "release":if(!t.lease)return null;t.lease=false;break;
   case "complete":if(s.fenced||t.loc!=="receiver")return null;t.loc="retiring";t.receipt="success";break;
   case "abort":if(!["queue","receiver"].includes(t.loc))return null;n.q=n.q.filter(x=>x!==i);t.loc=m==="postcommit_recover"?"recovered":"retiring";t.receipt="abort";break;
   case "destroy":if(!retiring(t)||(t.lease&&m!=="destroy_live_lease"))return null;t.loc="destroyed";t.drop++;break;
   default:throw Error("bad event");
  }
  return n;
 }
 function invariant(s,cap){
  if(s.q.length>cap||new Set(s.q).size!==s.q.length)return "queue bound";
  if(s.restarted&&s.t.some(live))return "restart before resource quiescence";
  for(let i=0;i<2;i++){
   const t=s.t[i];
   if((t.loc==="queue")!==s.q.includes(i))return "queue ownership";
   if(t.permit&&t.loc!=="escrow")return "permit outside escrow";
   if(t.lease&&!["receiver","retiring"].includes(t.loc))return "active lease outlives owner";
   if(t.drop!==Number(t.loc==="destroyed"))return "destruction uniqueness";
   if(t.committed!==["queue","receiver","retiring","destroyed"].includes(t.loc))return "commit ownership";
   if(t.receipt==="recovered"&&t.loc!=="recovered")return "recovery must use fresh owner";
   if(["retiring","destroyed"].includes(t.loc)&&!["success","abort"].includes(t.receipt))return "missing terminal receipt";
   if(["source","escrow","queue","receiver"].includes(t.loc)&&t.receipt!==null)return "premature receipt";
  }
  return null;
 }
 function transition(s,e,n){
  if(e.op==="permit"&&s.fenced)return "post-fence permit";
  for(let i=0;i<2;i++){
   const a=s.t[i],b=n.t[i];
   if(a.loc!=="source"&&b.loc==="source")return "source resurrection";
   if(a.receipt&&a.receipt!==b.receipt)return "receipt changed";
   if(a.committed&&!b.committed)return "commit reversed";
  }
  return null;
 }
 function explore(cap,m="none"){
  const start=initial(),q=[{s:start,p:-1,e:null}],seen=new Set([key(start)]);
  let edges=0,denied=0;const coverage={recover:0,lateCommit:0,retireLease:0,blockedDestroy:0,blockedRestart:0,restart:0,complete:0,full:0};
  function path(k,e){let p=[e];while(q[k].p!==-1){p.push(q[k].e);k=q[k].p}return p.reverse()}
  for(let k=0;k<q.length;k++){
   const s=q[k].s;
   for(const e of events){
    const before=key(s),n=step(s,e,cap,m);assert(key(s)===before,"input mutation");
    const t=s.t[e.i];
    if(!n){denied++;if(e.op==="destroy"&&retiring(t)&&t.lease)coverage.blockedDestroy++;if(e.op==="restart"&&s.fenced&&!s.restarted&&s.t.some(live))coverage.blockedRestart++;if(e.op==="commit"&&t.loc==="escrow"&&t.permit&&s.q.length===cap)coverage.full++;continue;}
    edges++;
    const error=invariant(n,cap)||transition(s,e,n);if(error)return {error,path:path(k,e)};
    if(e.op==="reject")coverage.recover++;
    if(e.op==="commit"&&s.fenced)coverage.lateCommit++;
    if(["complete","abort"].includes(e.op)&&t.lease)coverage.retireLease++;
    if(e.op==="restart")coverage.restart++;
    if(e.op==="complete")coverage.complete++;
    const id=key(n);if(!seen.has(id)){assert(q.length<20000,"state budget");seen.add(id);q.push({s:n,p:k,e});}
   }
  }
  for(const [k,v] of Object.entries(coverage))if(k!=="full"||cap===1)assert(v>0,"missing "+k);
  return {cap,states:q.length,edges,denied,coverage};
 }
 const positive=[explore(1),explore(2)],mutants={};
 for(const m of ["early_restart","post_fence_permit","resurrect_source","postcommit_recover","destroy_live_lease"]){const r=explore(2,m);assert(r.error&&r.path.length,"undetected "+m);mutants[m]=r;}
 return {positive,mutants,scope:"two distinct explicit move owners; one fence and restart; one lease per payload; abstract state transitions"};
}
console.log(JSON.stringify(escrowComposition(), null, 2));
