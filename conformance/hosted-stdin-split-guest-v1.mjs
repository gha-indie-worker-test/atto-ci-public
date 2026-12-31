// Bounded split-turn guest/host composition. The guest has no ambient input,
// begins once, then consumes precisely one validated nominal outcome tag.
// Model the trusted launcher and held-read gate, not arbitrary Wasm modules.
function explore(mutant=""){
 const initial={phase:0,wait:0,retired:false,physical:false,outcome:-1,revoked:false,tag:-1,exit:-1,dispatches:0,closed:false};
 const key=JSON.stringify,clone=s=>JSON.parse(key(s));
 const queue=[[initial,[]]],seen=new Set([key(initial)]);
 let transitions=0,invalid=0,retiredFirst=0,completedFirst=0,terminal=0;
 for(let i=0;i<queue.length;i++){
  const [s,trace]=queue[i],edges=[];
  const add=(name,fn)=>{const t=clone(s);fn(t);edges.push([name,t]);};
  if(s.phase===0&&!s.revoked)add("guest begin",t=>{t.phase=1;t.wait=1;});
  if(s.phase===1&&s.wait&&!s.physical&&s.outcome===-1&&!s.revoked)add("start",t=>{t.physical=true;});
  if(s.wait&&!s.retired)add("retire",t=>{t.retired=true;if(t.revoked)t.wait=0;});
  if(s.physical)for(let outcome=0;outcome<3;outcome++)add("complete "+outcome,t=>{t.physical=false;if(!t.revoked)t.outcome=outcome;});
  if(!s.revoked)add("revoke",t=>{t.revoked=true;t.outcome=-1;if(t.retired)t.wait=0;});
  if(s.revoked&&!s.wait&&!s.physical&&!s.closed)add("close",t=>{t.closed=true;});
  for(let tag=-1;tag<=3;tag++){
   const eligible=s.phase===1&&s.wait&&s.outcome!==-1&&!s.revoked&&(s.retired||mutant==="early-resume");
   if(!eligible||tag!==s.outcome&&mutant!=="wrong-tag"){
    invalid++;
    if(mutant==="duplicate-resume"&&s.phase===2&&tag===s.tag)add("duplicate resume",t=>{t.dispatches++;});
    continue;
   }
   add("resume "+tag,t=>{t.phase=2;t.tag=tag;t.exit=[7,11,14][tag]??-1;t.dispatches++;t.wait=0;t.outcome=-1;});
  }
  if(mutant==="early-close"&&s.revoked&&!s.closed&&(s.wait||s.physical))add("early close",t=>{t.closed=true;});
  for(const [name,t] of edges){
   transitions++;let error=null;
   if(t.dispatches>1)error="duplicate guest resume";
   if(name.startsWith("resume ")&&(!s.retired||s.revoked||s.phase!==1||t.tag!==s.outcome))error="unauthorized or wrong nominal outcome";
   if(t.phase===2&&t.exit!==[7,11,14][t.tag])error="incorrect outcome branch";
   if(t.closed&&(!t.revoked||t.wait||t.physical))error="early retirement";
   if(name.startsWith("complete")&&s.wait&&!s.revoked){if(s.retired)retiredFirst++;else completedFirst++;}
   if(name.startsWith("resume")&&t.tag>0)terminal++;
   if(error)return {error,trace:[...trace,name]};
   const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
  }
 }
 return {states:seen.size,transitions,invalid,retiredFirst,completedFirst,terminal};
}
const profile=explore();if(profile.error||!profile.retiredFirst||!profile.completedFirst||!profile.terminal)throw Error(JSON.stringify(profile));
const controls=["early-resume","wrong-tag","duplicate-resume","early-close"].map(mutant=>({mutant,...explore(mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected "+c.mutant);
console.log(JSON.stringify({profile,controls},null,2));
