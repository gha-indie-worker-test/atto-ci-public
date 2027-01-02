// Research draft: Model structured task-scope cancellation and join before disposal
// Structured concurrency research; complements existing continuation and cleanup proofs. Single scope, finite children, explicit disposal.
// Host-only finite oracle; NOT guest/compiler/runtime evidence or a general proof.
// Run: node formal/ResearchTaskScopeJoinV1.mjs
// Wave 2: stronger finite model and regression assertions; not guest evidence.
(function suite(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 function run(events){let closing=false,disposed=false,next=0;const live=new Map(),rejected=[];for(const [op,id,ticket] of events){
 if(op==="spawn"&&!closing&&!live.has(id)&&next<Number.MAX_SAFE_INTEGER)live.set(id,++next);
 else if(op==="cancel")closing=true;
 else if(op==="finish"&&live.has(id)&&live.get(id)===ticket)live.delete(id);
 else if(op==="dispose"&&closing&&live.size===0&&!disposed)disposed=true;
 else rejected.push([op,id,ticket]);
 check(!disposed||(closing&&live.size===0),"disposal invariant");}
 return {disposed,live:live.size,rejected};}
 const a=run([["spawn","a"],["finish","a",1],["spawn","a"],["finish","a",1],["cancel"],["dispose"],["finish","a",2],["dispose"]]);
 check(a.disposed&&a.rejected.length===2,"stale completion cannot retire reused child");
 check(!run([["spawn","a"],["cancel"],["dispose"]]).disposed,"cancel not completion");
 const b=run([["cancel"],["spawn","a"],["dispose"],["dispose"]]);check(b.disposed&&b.rejected.length===2,"close and disposal monotonic");
 const c=run([["spawn","a"],["spawn","b"],["cancel"],["finish","b",1],["finish","a",1],["dispose"]]);check(!c.disposed&&c.live===1,"cross-child completion rejected");
})();
console.log("host model assertions passed");
