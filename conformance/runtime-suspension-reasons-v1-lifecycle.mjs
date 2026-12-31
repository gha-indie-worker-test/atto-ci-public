// Bounded abstract lifecycle oracle. Not a production refinement, liveness or memory-model proof.
// Release is an abstract logical handoff, not a literal backend park syscall.
function check(){
 const actions=["arm","release","ready","cancel","fail","claim","resume","cleanup","retire","reclaim","stale","wrong_domain"];
 const initial={armed:false,released:false,park:false,winner:null,claimed:false,guest:false,clean:false,retired:false,reclaimed:false};
 const step=(s,e)=>{
   if(s.reclaimed)return s;
   if(e==="arm"&&!s.armed)return {...s,armed:true};
   if(!s.armed)return s;
   if(e==="release"&&!s.released)return {...s,released:true,park:s.winner===null};
   if(["ready","cancel","fail"].includes(e)&&s.winner===null)return {...s,winner:e};
   if(e==="claim"&&s.released&&s.winner!==null&&!s.claimed)return {...s,claimed:true};
   if(e==="resume"&&s.claimed&&s.winner==="ready"&&!s.guest)return {...s,guest:true};
   if(e==="cleanup"&&s.claimed&&s.winner!=="ready"&&!s.clean)return {...s,clean:true};
   if(e==="retire"&&(s.guest||s.clean)&&!s.retired)return {...s,retired:true};
   if(e==="reclaim"&&s.retired&&!s.reclaimed)return {...s,reclaimed:true};
   return s;
 };
 // Capture an ordered prefix only, independent from the scheduling transition.
 // Capacity 0 is enabled-but-full, -1 is disabled; overflow is sticky.
 const project=(s,e,n)=>s===n?null:e==="release"?(n.park?"park":"release_fast"):e;
 const coreKey=s=>JSON.stringify(s);
 let totalStates=0,totalTransitions=0,comparisons=0;
 let outcomes={fast:false,park:false,cleanup:false,guest:false,loss:false};
 for(const capacity of [-1,0,1,2,4]){
   const queue=[{s:initial,log:[],loss:false}],seen=new Set();
   while(queue.length){
     const q=queue.pop(),key=JSON.stringify(q);if(seen.has(key))continue;seen.add(key);
     for(const e of actions){
       const s=q.s,n=step(s,e);totalTransitions++;
       if(s.winner!==null&&n.winner!==s.winner)throw Error("changed terminal winner");
       if(n.claimed&&(!n.released||n.winner===null))throw Error("claim before release or winner");
       if(n.guest&&(!n.claimed||n.winner!=="ready"))throw Error("wrong guest resume authority");
       if(n.clean&&(!n.claimed||n.winner==="ready"||n.winner===null))throw Error("wrong cleanup authority");
       if(n.guest&&n.clean)throw Error("guest and cleanup overlap");
       if(n.reclaimed&&(!n.retired||!(n.guest||n.clean)))throw Error("early reclaim");
       if(s.park&&!n.park)throw Error("park observation mutated");
       if(e==="release"&&s.winner!==null&&n!==s&&n.park)throw Error("fabricated fast-path park");
       if(["stale","wrong_domain"].includes(e)&&n!==s)throw Error("foreign authority");
       let log=q.log,loss=q.loss;const edge=project(s,e,n);
       if(capacity>=0&&edge!==null){if(log.length<capacity)log=[...log,edge];else loss=true;}
       const next={s:n,log,loss};
       // Neither recorder configuration nor its loss can modify the core projection.
       if(coreKey(next.s)!==coreKey(step(s,e)))throw Error("instrumentation changed scheduling");
       if(capacity>=0&&log.length>capacity)throw Error("unbounded recorder");
       if(q.loss&&!loss)throw Error("loss cleared");
       if(capacity<0&&(log.length||loss))throw Error("disabled recorder side effects");
       comparisons++;
       outcomes.fast ||= n.released&&!n.park;
       outcomes.park ||= n.park;
       outcomes.cleanup ||= n.clean;
       outcomes.guest ||= n.guest;
       outcomes.loss ||= loss;
       queue.push(next);
     }
   }
   totalStates+=seen.size;
 }
 if(Object.values(outcomes).some(v=>!v))throw Error("missing witness");
 return {states:totalStates,transitions:totalTransitions,projectionComparisons:comparisons,capacities:5,outcomes};
}
console.log(JSON.stringify(check()));
