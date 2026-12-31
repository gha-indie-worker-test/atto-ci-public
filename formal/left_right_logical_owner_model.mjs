// Bounded SC logical-owner lifecycle abstraction, one slot, two incarnations.
// Does not model replica contents, actual scheduler, authority issuance, or weak memory.
function explore(mutant="none"){
 // Logical owner incarnation is 1 or 2; carrier is independently 0 or 1.
 // A stale capability for incarnation 1 remains available after slot retirement.
 const start={owner:1,carrier:0,slot:0,guard:0,cancel:0,physical:0,closed:0,old:0};
 const nodes=[{s:start,p:-1,op:"initial"}],seen=new Set([JSON.stringify(start)]);
 let edges=0, migrations=0,reuses=0,rejections=0;
 for(let k=0;k<nodes.length;k++){
  const s=nodes[k].s,next=[];
  const add=(op,f)=>{const t={...s};f(t);next.push([op,t]);};
  if(!s.closed)add("migrate",t=>{t.carrier=1-t.carrier;});
  if(!s.closed&&!s.physical&&s.slot<4)add("acquire",t=>{t.slot++;t.guard=t.owner;t.physical=1;t.cancel=0;});
  if(s.physical&&!s.cancel)add("request cancellation",t=>{t.cancel=1;if(mutant==="early_release")t.slot++;});
  if(s.physical)add("retire",t=>{t.physical=0;t.slot++;t.old=t.guard;t.guard=0;t.cancel=0;});
  if(!s.physical&&s.owner===1)add("reuse logical task identity with new generation",t=>{t.owner=2;});
  if(s.physical&&s.old&&s.old!==s.guard)add("attempt stale release",t=>{if(mutant==="ignore_generation"){t.slot++;t.physical=0;t.guard=0;}});
  if(s.physical)add("attempt wrong owner read",t=>{if(mutant==="carrier_is_owner")t.closed=2;});
  if(!s.closed)add("request close",t=>{t.closed=1;});
  for(const [op,t] of next){
   edges++;if(op==="migrate"&&s.physical)migrations++;if(op.startsWith("reuse"))reuses++;if(op.startsWith("attempt"))rejections++;
   let bad=null;
   if((t.slot%2===1)!==!!t.physical)bad="ticket released before physical retirement";
   if(op==="attempt stale release"&&t.physical!==s.physical)bad="stale generation retired new task's loan";
   if(t.closed===2)bad="carrier identity accepted as logical authority";
   if(bad){const trace=[op];for(let j=k;j>=0;j=nodes[j].p)trace.push(nodes[j].op);return {mutant,states:nodes.length,edges,bad,trace:trace.reverse()};}
   const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);nodes.push({s:t,p:k,op});}
  }
 }
 return {mutant,states:nodes.length,edges,migrations,reuses,rejections};
}
function run(){const r=["none","early_release","ignore_generation","carrier_is_owner"].map(explore);if(r[0].bad||!r[0].migrations||!r[0].reuses||!r[0].rejections||r.slice(1).some(x=>!x.bad))throw Error(JSON.stringify(r));return r;}
console.log(JSON.stringify(run(),null,2));
