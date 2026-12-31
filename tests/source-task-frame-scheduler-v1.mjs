// Bounded source-task frame lifecycle and success-publication model.
function verify(){
 const key=JSON.stringify,check=(x,m)=>{if(!x)throw Error(m)};
 const initial={phase:"new",frame:"minted",dispatch:0,lease:false,ready:false,cancel:false,cleanup:false,callback:0,incomplete:false,published:false};
 const actions=["queue","enter","await","sleep","stdio","cooperate","wake","leave","cancel","cancel-cleanup","finish","retire-start","retire-ok","retire-fail","publish"];
 function step(s,a,m=""){
  const n={...s};
  switch(a){
   case "queue":if(s.dispatch||s.lease||!(s.phase==="new"||(s.phase==="wait"&&s.ready)))return null;n.phase="queued";n.dispatch=1;n.ready=false;break;
   case "enter":if(s.phase!=="queued"||s.dispatch!==1||s.lease)return null;if(!["minted","suspended"].includes(s.frame))return null;n.phase="running";n.lease=true;n.frame="running";break;
   case "await":case "sleep":case "stdio":case "cooperate":
    if(s.phase!=="running"||!s.lease||s.frame!=="running")return null;
    n.phase="wait";if(m!=="skip-suspend")n.frame="suspended";if(a==="cooperate")n.ready=true;break;
   case "wake":if(s.phase!=="wait"||s.ready)return null;n.ready=true;break;
   case "leave":if(!s.dispatch||s.phase==="running"||(!s.lease&&s.phase!=="terminal"))return null;n.dispatch=0;n.lease=false;break;
   case "cancel":
    if(s.phase==="terminal"||s.cleanup)return null;n.phase="terminal";n.cancel=true;n.ready=false;
    if(m==="cancel-free")n.frame="retired";break;
   case "cancel-cleanup":
    if(s.phase==="terminal"||s.cancel)return null;
    n.cancel=true;n.cleanup=true;if(s.phase==="wait")n.ready=true;
    if(m==="cancel-cleanup-free")n.frame="retired";break;
   case "finish":if(s.phase!=="running"||!s.lease)return null;n.phase="terminal";break;
   case "retire-start":
    if(s.phase!=="terminal"||s.callback||s.incomplete||((s.lease||s.dispatch)&&m!=="early-retire"))return null;n.callback=1;break;
   case "retire-ok":if(s.callback!==1)return null;n.callback=2;n.frame="retired";break;
   case "retire-fail":if(s.callback!==1)return null;n.callback=3;n.incomplete=true;if(m==="failed-cleanup-free")n.frame="retired";break;
   case "publish":if(s.phase!=="terminal"||s.published||s.cancel||((s.callback!==2||s.frame!=="retired")&&m!=="early-publish"))return null;n.published=true;break;
  }
  return n;
 }
 const q=[initial],seen=new Set([key(initial)]),mutants=Object.fromEntries(["skip-suspend","cancel-free","cancel-cleanup-free","early-retire","failed-cleanup-free","early-publish"].map(m=>[m,0]));let checks=0,accepted=0,retired=0,success=0,cleanupWait=0;const suspension={await:0,sleep:0,stdio:0,cooperate:0};
 for(let i=0;i<q.length;i++)for(const a of actions){const s=q[i],n=step(s,a);checks++;
  if(n){accepted++;
   check(n.phase!=="running"||(n.lease&&n.dispatch===1&&n.frame==="running"),"running frame authority");
   check(n.phase!=="wait"||n.frame==="suspended","waiting frame ownership");
   check(n.callback===0||n.phase==="terminal"&&!n.lease&&!n.dispatch,"early callback");
   check(n.frame!=="retired"||(n.phase==="terminal"&&n.callback===2&&!n.incomplete&&!n.dispatch&&!n.lease),"early reclamation");
   check(!n.published||n.callback===2&&n.frame==="retired","early success publication");
   check(n.callback!==3||n.incomplete&&n.frame!=="retired","quarantine");
   if(s.frame==="retired")check(n.frame==="retired","revival");
   if(a in suspension)suspension[a]++;
   if(n.cleanup&&n.phase==="wait")cleanupWait++;
   if(n.frame==="retired")retired++;
   if(n.published)success++;
   const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}
  }
  for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;
 }
 check(Object.values(mutants).every(x=>x>0),"undetected mutant");
 return {states:seen.size,checks,accepted,suspension,cleanupWait,retired,success,mutants,scope:"one task, at most one dispatch debt, serialized abstract steps, success publication only; no production refinement, wait epoch or memory model proof"};
}
console.log(JSON.stringify(verify()));
