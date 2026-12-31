// Candidate host trace oracle, not an evidence authenticator. Events and authority claims must be independently sourced from actual runtime traces.
// Fixed two-node, two-epoch schema. Run: node models/theatre-middleware-trace-v1.mjs
function checkTrace(events){
 const requests=new Map(), retired=new Set(); let epoch=1,policy=1,owner="A",crashed=false,oldClean=false;
 const require=(b,msg)=>{if(!b)throw Error(msg)};
 for(const e of events){
  const r=requests.get(e.id);
  switch(e.kind){
   case "admit":require(typeof e.id==="string"&&e.id.length>0&&!(crashed&&epoch===1)&&!r&&e.epoch===epoch&&e.owner===owner&&e.policy===policy&&!retired.has(policy),"invalid admission");requests.set(e.id,{epoch,owner,policy,applied:false,terminal:false,uncertain:false,clean:false});break;
   case "policy":require(e.policy===policy+1,"policy publication order");policy=e.policy;break;
   case "effect":require(!(crashed&&epoch===1)&&r&&!r.terminal&&!r.uncertain&&!r.applied&&e.epoch===epoch&&e.epoch===r.epoch&&e.owner===owner&&e.owner===r.owner&&e.policy===r.policy,"invalid effect");r.applied=true;break;
   case "crash":require(e.owner===owner&&!crashed,"invalid crash");crashed=true;for(const v of requests.values())if(v.epoch===epoch&&!v.terminal)v.uncertain=true;break;
   case "failover":require(crashed&&epoch===1&&e.epoch===2&&e.owner==="B"&&e.quorum===true,"invalid failover");epoch=e.epoch;owner=e.owner;break;
   case "reconcile":require(r&&r.uncertain&&epoch>r.epoch&&e.authoritative===true&&e.applied===r.applied,"invalid reconciliation");r.uncertain=false;r.terminal=true;break;
   case "reply":require(r&&!r.terminal&&!r.uncertain&&r.applied&&e.epoch===r.epoch,"invalid reply");r.terminal=true;break;
   case "cleanup":require(r&&r.terminal&&e.epoch===r.epoch&&!r.clean,"invalid cleanup");if(r.epoch===1&&crashed)require(oldClean,"remote cleanup not established");r.clean=true;break;
   case "old_cleanup":require(crashed&&e.epoch===1&&e.verified===true&&!oldClean,"invalid old cleanup");oldClean=true;break;
   case "retire":require(Number.isSafeInteger(e.policy)&&e.policy>=1&&e.policy<policy&&!retired.has(e.policy)&&[...requests.values()].every(v=>v.policy!==e.policy||v.clean),"premature retirement");retired.add(e.policy);break;
   default:throw Error("unknown event");
  }
 }
 return {requests:requests.size,terminal:[...requests.values()].filter(r=>r.terminal).length,clean:[...requests.values()].filter(r=>r.clean).length,epoch,policy,retired:[...retired]};
}
function tests(){
 const a={kind:"admit",id:"x",epoch:1,owner:"A",policy:1},effect={kind:"effect",id:"x",epoch:1,owner:"A",policy:1},p={kind:"policy",policy:2},crash={kind:"crash",owner:"A"},move={kind:"failover",epoch:2,owner:"B",quorum:true},rec={kind:"reconcile",id:"x",authoritative:true,applied:true},old={kind:"old_cleanup",epoch:1,verified:true},clean={kind:"cleanup",id:"x",epoch:1},ret={kind:"retire",policy:1};
 const positive=[a,effect,p,crash,move,rec,old,clean,ret,{kind:"admit",id:"y",epoch:2,owner:"B",policy:2},{kind:"effect",id:"y",epoch:2,owner:"B",policy:2},{kind:"reply",id:"y",epoch:2},{kind:"cleanup",id:"y",epoch:2}];
 const summary=checkTrace(positive);if(summary.terminal!==2||summary.clean!==2||summary.retired[0]!==1)throw Error("positive did not complete");
 const negatives={postCrashAdmission:[a,crash,{...a,id:"z"}],invalidId:[{...a,id:""}],invalidRetirement:[{kind:"retire",policy:0}],duplicate:[a,effect,effect],wrongPolicy:[a,p,{...effect,policy:2}],minority:[a,crash,{...move,quorum:false}],stale:[a,crash,move,effect],falseNoEffect:[a,effect,crash,move,{...rec,applied:false}],untrustedReconcile:[a,effect,crash,move,{...rec,authoritative:false}],prematureRetire:[a,p,ret],fakeCleanup:[a,effect,crash,move,rec,clean],duplicateReply:[a,effect,{kind:"reply",id:"x",epoch:1},{kind:"reply",id:"x",epoch:1}],unknown:[{kind:"unknown"}]};
 const rejected={};for(const [name,trace] of Object.entries(negatives)){try{checkTrace(trace)}catch(e){rejected[name]=e.message;continue}throw Error("accepted bad trace "+name);}
 return {summary,rejected};
}
export {checkTrace};
console.log(JSON.stringify(tests(),null,2));
