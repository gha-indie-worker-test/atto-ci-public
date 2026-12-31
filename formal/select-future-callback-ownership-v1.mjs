// MODEL_ONLY: one serialized Future slot, three monotonic ticket identities,
// captured one-shot notifications and retained terminal advisory authority.
// This is not a weak-memory or native implementation refinement proof.
function verify(){
 const actions=["register","resolve","fail","cancel","notify","close1","close2","close3","commit1","commit2","commit3"];
 const initial=()=>({status:0,slot:0,next:1,stored:0,notices:[],retired:[],commits:[],closed:[],delivered:[]});
 function step(s,e,m){
   const n=JSON.parse(JSON.stringify(s));
   if(e==="register"&&!s.slot&&s.next<=3){
     n.slot=s.next;n.next++;
     if(!s.status)n.stored=n.slot;
     else n.notices.push(n.slot);
   }else if(["resolve","fail","cancel"].includes(e)&&(!s.status||m==="terminal-overwrite")){
     n.status=["resolve","fail","cancel"].indexOf(e)+1;
     if(s.stored){n.notices.push(s.stored);if(m!=="duplicate-capture")n.stored=0;}
   }else if(e==="notify"&&s.notices.length){
     const id=n.notices.shift();n.delivered.push(id);n.retired.push(id);
     // Delivery advisory only; old captured callback may still run.
     if(m==="stale-notify"&&n.slot&&n.slot!==id)n.slot=0;
   }else if(e.startsWith("close")){
     const id=Number(e.slice(-1));
     if(s.slot===id||(m==="stale-close"&&s.slot)){
       n.closed.push(s.slot);n.slot=0;
       if(s.stored){if(m!=="leak")n.retired.push(s.stored);n.stored=0;}
     }
   }else if(e.startsWith("commit")){
     const id=Number(e.slice(-1));
     if(s.status&&(s.slot===id||(m==="stale-commit"&&s.slot))){
       n.commits.push(id);n.slot=0;
     }else if(m==="pending-commit"&&s.slot===id){n.commits.push(id);n.slot=0;}
     else if(m==="duplicate-commit"&&s.commits.includes(id))n.commits.push(id);
   }
   return n;
 }
 function invariant(s,p,e){
   if(p.status&&s.status!==p.status)return "terminal immutable";
   if(s.status&&s.stored)return "no callback stored in terminal slot";
   if(s.stored&&s.stored!==s.slot)return "callback belongs to live slot";
   for(let id=1;id<s.next;id++){
     const count=Number(s.stored===id)+s.notices.filter(x=>x===id).length+s.retired.filter(x=>x===id).length;
     if(count!==1)return "callback ownership conserved";
     if(s.commits.filter(x=>x===id).length>1)return "at most one commit per ticket";
   }
   if(s.commits.length>p.commits.length&&(!p.status||p.slot!==Number(e.slice(-1))))return "commit needs terminal current ticket";
   if(e.startsWith("close")&&p.slot&&p.slot!==Number(e.slice(-1))&&s.slot!==p.slot)return "stale close cannot revoke successor";
   if(e==="notify"&&p.slot!==s.slot)return "advisory notification cannot revoke successor";
   if(new Set(s.delivered).size!==s.delivered.length)return "one notice per ticket";
   return null;
 }
 function explore(m=""){
   const start=initial(),q=[[start,[]]],seen=new Set([JSON.stringify(start)]);let edges=0,staleNotice=0,late=0;
   for(let i=0;i<q.length;i++){
     const [s,trace]=q[i];
     for(const e of actions){
       edges++;
       const n=step(s,e,m),failure=invariant(n,s,e);
       if(failure)return {failure,trace:[...trace,e],states:seen.size,edges};
       if(e==="notify"&&s.notices.length&&s.slot&&s.notices[0]!==s.slot)staleNotice++;
       if(e==="register"&&s.status&&!s.slot&&s.next<=3)late++;
       const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push([n,[...trace,e]]);}
     }
   }
   return {states:seen.size,edges,staleNotice,late};
 }
 const base=explore();if(base.failure||!base.staleNotice||!base.late)throw Error(JSON.stringify(base));
 const mutants={};for(const m of ["terminal-overwrite","duplicate-capture","stale-notify","stale-close","leak","stale-commit","pending-commit","duplicate-commit"]){const x=explore(m);if(!x.failure)throw Error("undetected "+m);mutants[m]=x;}
 return {base,mutants};
}
console.log(JSON.stringify(verify()));
