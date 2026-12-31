// Bounded interleavings of one acquisition and one drain/reclaim; abstract atomic compare-and-publish, not machine memory ordering.
function interleavings(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 // One acquisition attempt races a drain/reclaim controller. The version is
 // a logical unbounded nonwrapping mutation epoch in this finite trace.
 const start={phase:"live",epoch:0,lease:false,pcA:0,pcD:0,snapshot:null,accepted:false};
 let schedules=0,good=0,bad=null;
 function run(s,trace,unsafe){
  if(s.pcA===2&&s.pcD===2){schedules++;if(!unsafe){assert(!(s.phase==="free"&&s.lease),"reclaimed live lease");good++}else if(s.phase==="free"&&s.lease&&!bad)bad=trace;return}
  if(s.pcA<2){
   let q={...s};
   if(s.pcA===0){q.snapshot=s.phase==="live"?s.epoch:null;q.pcA=1;}
   else {if(s.snapshot!==null&&!s.lease&&(unsafe||(s.phase==="live"&&s.epoch===s.snapshot))){q.lease=true;q.accepted=true;q.epoch++;}q.pcA=2;}
   run(q,[...trace,{action:s.pcA===0?"check":"commit",state:q}],unsafe);
  }
  if(s.pcD<2){
   let q={...s};
   if(s.pcD===0){q.phase="draining";q.epoch++;q.pcD=1;}
   else {if(!s.lease){q.phase="free";q.epoch++;}q.pcD=2;}
   run(q,[...trace,{action:s.pcD===0?"drain":"reclaim",state:q}],unsafe);
  }
 }
 run(start,[],false);const safeSchedules=schedules;run(start,[],true);assert(good===6&&bad,"missing schedule or counterexample");
 return {safeSchedules,unsafeSchedules:schedules-safeSchedules,splitCheckUseCounterexample:bad};
}
console.log(JSON.stringify(interleavings()));
