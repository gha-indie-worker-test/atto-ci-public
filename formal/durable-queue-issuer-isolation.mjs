// Same-generation host queue issuer reference. Fixed finite bounds; no Rust atomic memory model.
const verify = function verify() {
 const ROOTS=2,MAX_ISSUER=3,MAX_SEQUENCE=3,MAX_TICKETS=4;
 const initial={next:1,roots:[null,null],tickets:[]};
 const copy=s=>JSON.parse(JSON.stringify(s));
 const eq=(a,b)=>a.issuer===b.issuer&&a.seq===b.seq&&a.op===b.op;
 const same=(a,b,mut)=> (mut==="omit-issuer"||a.issuer===b.issuer)&&a.seq===b.seq&&a.op===b.op;
 function transition(s,a,mut) {
  const [kind,i,arg]=a, q=s.roots[i], n=copy(s), t=n.roots[i];
  if(kind==="new"){
   if(q||s.next>MAX_ISSUER)return null;
   n.roots[i]={issuer:mut==="reuse-issuer"?1:s.next,nextSeq:1,lane:[],claimed:false};n.next++;return n;
  }
  if(!q)return null;
  if(kind==="drop"){if(q.lane.length)return null;n.roots[i]=null;return n;}
  if(kind==="enqueue"){
   if(s.tickets.length>=MAX_TICKETS||q.lane.length>=2||q.lane.some(k=>s.tickets[k].op===arg)||q.nextSeq>MAX_SEQUENCE)return null;
   n.tickets.push({issuer:q.issuer,seq:q.nextSeq,op:arg});
   t.lane.push(n.tickets.length-1);
   t.nextSeq=mut==="reuse-sequence"?q.nextSeq:q.nextSeq+1;
   return n;
  }
  if(arg>=s.tickets.length)return null;
  const pos=q.lane.findIndex(k=>same(s.tickets[k],s.tickets[arg],mut));
  if(pos<0)return null;
  if(kind==="claim"){
   if((pos!==0&&mut!=="claim-waiter")||q.claimed)return null;t.claimed=true;return n;
  }
  if(kind==="finish"){
   if(pos!==0||!q.claimed)return null;t.lane.shift();t.claimed=false;return n;
  }
  if(kind==="cancel-head"){
   if(pos!==0||q.claimed)return null;t.lane.shift();return n;
  }
  if(kind==="cancel-waiter"){
   if(pos===0)return null;t.lane.splice(pos,1);return n;
  }
  throw Error("unknown action");
 }
 function check(s,n,a){
  const [kind,i,arg]=a,q=s.roots[i],t=n.roots[i];
  if(kind==="new"){
   if(t.issuer!==s.next||n.next!==s.next+1)return "issuer-reuse";
  } else if(kind==="enqueue"){
   const issued=n.tickets[n.tickets.length-1];
   if(t.nextSeq!==q.nextSeq+1||s.tickets.some(k=>eq(k,issued)))return "sequence-reuse";
  } else if(["claim","finish","cancel-head","cancel-waiter"].includes(kind)){
   const pos=q.lane.findIndex(k=>k===arg);
   if(pos<0)return "foreign-or-stale-ticket";
   if(kind!=="cancel-waiter"&&pos!==0)return "non-fifo-action";
   if(kind==="cancel-waiter"&&pos===0)return "head-as-waiter";
  }
  return null;
 }
 function explore(mut){
  const nodes=[{s:initial,parent:-1,a:null}], seen=new Set([JSON.stringify(initial)]);
  let attempts=0,edges=0,deniedForeign=0,deniedStale=0;
  for(let j=0;j<nodes.length;j++){
   const s=nodes[j].s;
   const acts=[];
   for(let i=0;i<ROOTS;i++){
    acts.push(["new",i,0],["drop",i,0],["enqueue",i,1],["enqueue",i,2]);
    for(let k=0;k<s.tickets.length;k++)for(const a of ["claim","finish","cancel-head","cancel-waiter"])acts.push([a,i,k]);
   }
   for(const a of acts){
    attempts++;const n=transition(s,a,mut);
    if(!n){
     const [kind,i,arg]=a,q=s.roots[i];
     if(q&&["claim","finish","cancel-head","cancel-waiter"].includes(kind)&&!q.lane.includes(arg)){
      if(s.tickets[arg].issuer!==q.issuer&&q.lane.some(k=>s.tickets[k].seq===s.tickets[arg].seq&&s.tickets[k].op===s.tickets[arg].op))deniedForeign++;
      if(s.tickets[arg].issuer===q.issuer)deniedStale++;
     }
     continue;
    }
    edges++;const err=check(s,n,a);
    if(err){const trace=[a];for(let k=j;k>=0&&nodes[k].a;k=nodes[k].parent)trace.push(nodes[k].a);return {mut,violation:err,trace:trace.reverse()};}
    const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);nodes.push({s:n,parent:j,a});}
   }
  }
  return {mut,states:nodes.length,attempts,edges,deniedForeign,deniedStale};
 }
 const baseline=explore("none");
 if(baseline.violation||!baseline.deniedForeign||!baseline.deniedStale)throw Error("baseline or witness failure");
 const expected={"omit-issuer":"foreign-or-stale-ticket","reuse-issuer":"issuer-reuse","reuse-sequence":"sequence-reuse","claim-waiter":"non-fifo-action"};
 const controls=Object.entries(expected).map(([m,v])=>{const x=explore(m);if(x.violation!==v)throw Error(JSON.stringify(x));return x;});
 return {scope:{roots:ROOTS,issuerCap:MAX_ISSUER,sequenceCap:MAX_SEQUENCE,ticketCap:MAX_TICKETS},baseline,controls};
};
console.log(JSON.stringify(verify()));
