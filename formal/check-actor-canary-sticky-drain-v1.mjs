// Bounded serialized reference; no distributed routing or runtime proof.
function checkCanary(){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)}, key=JSON.stringify;
 const mutants=["stale-cas","ignore-health","ignore-seam","reroute-sticky","early-retire","drop-inflight","admit-disabled"];
 const killed=Object.fromEntries(mutants.map(x=>[x,0]));
 let states=0,edges=0,accepted=0,rollbacks=0,drainAfterRollback=0,blockedSticky=0;
 // Two affinity buckets, baseline/candidate, abstract weights 0/1/2.
 // epoch bound deliberately small; no traffic-distribution claim.
 const initial={epoch:0,weight:0,loaded:true,healthy:true,compatible:true,session:[-1,-1],work:[-1,-1]};
 function step(s,op,i,arg,mut=""){
   const n={...s,session:s.session.slice(),work:s.work.slice()};
   const desired=i<s.weight?1:0;
   switch(op){
     case "route":
       if(s.epoch>=2||(i!==s.epoch&&mut!=="stale-cas")||arg===s.weight||
          (arg>0&&(!s.loaded||!s.healthy||!s.compatible)))return null;
       n.epoch++;n.weight=arg;
       if(mut==="drop-inflight"&&arg===0)n.work=n.work.map(x=>x===1?-1:x);
       break;
     case "health":n.healthy=!s.healthy;break;
     case "seam":n.compatible=!s.compatible;break;
     case "admit":{
       if(s.work[i]!==-1)return null;
       const v=s.session[i]===-1||mut==="reroute-sticky"?desired:s.session[i];
       if(v===1&&(!s.loaded||(!s.weight&&mut!=="admit-disabled")||
         (!s.healthy&&mut!=="ignore-health")||(!s.compatible&&mut!=="ignore-seam")))return null;
       // Baseline remains ready in this finite model.
       n.session[i]=v;n.work[i]=v;break;
     }
     case "finish":if(s.work[i]===-1)return null;n.work[i]=-1;break;
     case "close":if(s.session[i]===-1||s.work[i]!==-1)return null;n.session[i]=-1;break;
     case "retire":
       if(!s.loaded||s.weight!==0||(mut!=="early-retire"&&
          (s.session.includes(1)||s.work.includes(1))))return null;
       n.loaded=false;break;
     default:throw Error(op);
   }
   return n;
 }
 function invariant(s){
   return s.epoch>=0&&s.epoch<=2&&[0,1,2].includes(s.weight)&&
      (s.loaded||(!s.weight&&!s.session.includes(1)&&!s.work.includes(1)))&&
      s.work.every((v,i)=>v===-1||v===s.session[i]);
 }
 function edge(s,op,i,arg,n){
   if(!invariant(n))return false;
   if(op==="route")return i===s.epoch&&n.epoch===s.epoch+1&&n.weight===arg&&
     key(n.session)===key(s.session)&&key(n.work)===key(s.work);
   if(n.epoch!==s.epoch||n.weight!==s.weight)return false;
   if(op==="admit"){
     const v=n.work[i];return s.work[i]===-1&&
       (s.session[i]===-1?v===(i<s.weight?1:0):v===s.session[i])&&
       (v!==1||(s.loaded&&s.weight>0&&s.healthy&&s.compatible));
   }
   if(op==="retire")return !s.weight&&!s.session.includes(1)&&!s.work.includes(1);
   return true;
 }
 const actions=[];
 for(let e=0;e<=2;e++)for(let w=0;w<=2;w++)actions.push(["route",e,w]);
 for(let i=0;i<2;i++)for(const op of ["admit","finish","close"])actions.push([op,i,0]);
 for(const op of ["health","seam","retire"])actions.push([op,0,0]);
 const q=[initial],seen=new Set([key(initial)]);
 for(let j=0;j<q.length;j++){
   const s=q[j];states++;assert(invariant(s),"state");
   for(const [op,i,arg] of actions){
     edges++;const n=step(s,op,i,arg);
     if(n){accepted++;assert(edge(s,op,i,arg,n),"transition "+op);
       if(op==="route"&&s.weight>0&&!arg)rollbacks++;
       if(op==="finish"&&s.work[i]===1&&!s.weight)drainAfterRollback++;
       const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n)}
     }else if(op==="admit"&&s.session[i]===1&&s.work[i]===-1&&!s.weight)blockedSticky++;
     for(const m of mutants){const bad=step(s,op,i,arg,m);if(bad&&!edge(s,op,i,arg,bad))killed[m]++;}
   }
 }
 // Arithmetic boundary check of integer basis points; not a real hash test.
 let bps=0;for(let i=0;i<10000;i++)if(i<100)bps++;
 assert(bps===100,"one percent bucket threshold");
 for(const m of mutants)assert(killed[m]>0,"surviving "+m);
 for(const x of [rollbacks,drainAfterRollback,blockedSticky])assert(x>0,"missing witness");
 return {states,edges,accepted,rollbacks,drainAfterRollback,blockedSticky,onePercentBuckets:bps,mutationWitnesses:killed};
}
console.log(JSON.stringify(checkCanary()));
