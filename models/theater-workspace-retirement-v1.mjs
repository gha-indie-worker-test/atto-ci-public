// Bounded host model: three ordered workspace revisions, one deployment unit.
// Abstract independent approval and current traffic/dependency/retention checks.
// No real deployment, identity authentication, filesystem, network, or liveness proof.
function verifyWorkspaceRetirement(){
 const initial={head:1,plan:0,approval:0,live:true,traffic:true,dependents:true,retention:false};
 const removed=h=>h===2;
 function next(s,mutant){
   const out=[]; const emit=(a,p)=>out.push([a,{...s,...p}]);
   if(s.head<3)emit("advance_head",{head:s.head+1});
   if(s.plan!==s.head)emit("compute_plan",{plan:s.head});
   if(s.live){
     emit("toggle_traffic",{traffic:!s.traffic});
     emit("toggle_dependents",{dependents:!s.dependents});
     emit("toggle_retention_review",{retention:!s.retention});
     if(s.plan===s.head&&removed(s.head)&&!s.traffic&&!s.dependents&&s.retention)
       emit("approve_retirement",{approval:s.plan});
     const authorized=(s.approval===s.plan&&s.plan!==0)||mutant==="plan_is_authority";
     const current=(s.plan===s.head&&removed(s.head))||mutant==="stale_plan";
     const safe=(!s.traffic&&!s.dependents&&s.retention)||mutant==="skip_live_checks";
     if(authorized&&current&&safe)emit("apply_retirement",{live:false});
     if(mutant==="auto_delete"&&removed(s.head))emit("compute_plan",{plan:s.head,live:false});
   }
   return out;
 }
 function violation(s,a,t){
   if(a!=="apply_retirement"&&s.live!==t.live)return "planning changed live deployment";
   if(a==="apply_retirement"){
     if(s.plan!==s.head||!removed(s.head))return "stale or invalid retirement plan";
     if(s.approval!==s.plan||!s.approval)return "missing independent retirement approval";
     if(s.traffic||s.dependents||!s.retention)return "live dependency/traffic/retention violation";
   }
   return null;
 }
 function explore(mutant){
   const q=[[initial,[]]],seen=new Set([JSON.stringify(initial)]);let transitions=0,witness=null;
   for(let i=0;i<q.length;i++){
     const [s,trace]=q[i];if(!s.live&&!witness)witness=trace;
     for(const [a,t] of next(s,mutant)){
       transitions++;const why=violation(s,a,t);
       if(why)return {states:seen.size,transitions,violation:why,trace:[...trace,a]};
       const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push([t,[...trace,a]]);}
     }
   }
   return {states:seen.size,transitions,violation:null,retirementWitness:witness};
 }
 const correct=explore(null);if(correct.violation||!correct.retirementWitness)throw Error("invalid correct model");
 const mutants={};for(const m of ["plan_is_authority","stale_plan","skip_live_checks","auto_delete"]){mutants[m]=explore(m);if(!mutants[m].violation)throw Error("mutation survived "+m);}
 return {bounds:{workspaceRevisions:3,units:1,booleanLiveChecks:3},correct,mutants};
}
console.log(JSON.stringify(verifyWorkspaceRetirement(),null,2));
