// Finite abstract mailbox model: 1..4 DATA slots, one in-flight handler,
// bounded total admissions, independent STOP transition. NOT a scheduler proof.
// Enabledness is not fairness; external handler completion is an assumption.
import test from 'node:test';
import assert from 'node:assert/strict';
function mailboxModel(capacity=2, mutant="none"){
 const initial={queued:0,active:0,accepted:0,settled:0,discarded:0,stop:"none",retired:false};
 const key=s=>JSON.stringify(s);const seen=new Set([key(initial)]),q=[{s:initial,trace:[]}];let edges=0,stopChecks=0;
 function next(s){
  const out=[];const add=(label,patch)=>out.push([label,{...s,...patch}]);
  if(s.retired)return out;
  if(s.stop!=="observed"&&s.accepted<capacity+2&&s.queued<capacity)add("admit DATA",{queued:s.queued+1,accepted:s.accepted+1});
  if(s.stop==="none")add("request STOP",{stop:"pending"});
  if(s.stop==="pending"&&(mutant!=="shared-lane"||s.queued<capacity))add("observe STOP",{stop:"observed"});
  if(s.queued>0&&s.active===0&&s.stop!=="observed")add("dispatch",{queued:s.queued-1,active:1});
  if(s.active>0)add("physical completion",{active:0,settled:s.settled+1});
  if(s.stop==="observed"&&s.queued>0)add("cancel queued",{queued:s.queued-1,discarded:s.discarded+1});
  if(s.stop==="observed"&&s.queued===0&&(s.active===0||mutant==="early-retire"))add("retire",{retired:true});
  if(mutant==="late-admit"&&s.stop==="observed"&&s.queued<capacity&&s.accepted<capacity+2)add("late admission",{queued:s.queued+1,accepted:s.accepted+1});
  return out;
 }
 for(let i=0;i<q.length;i++){
  const {s,trace}=q[i];const out=next(s);let violation=null;
  if(s.accepted!==s.queued+s.active+s.settled+s.discarded)violation="DATA conservation";
  else if(s.retired&&(s.queued!==0||s.active!==0||s.stop!=="observed"))violation="retirement before physical drain";
  else if(s.stop==="pending"){stopChecks++;if(!out.some(([l])=>l==="observe STOP"))violation="STOP admission depends on DATA capacity";}
  if(!violation&&s.stop==="observed"&&out.some(([,t])=>t.accepted>s.accepted))violation="admission after stop linearization";
  if(violation)return {states:seen.size,edges,stopChecks,violation,trace};
  for(const [label,t] of out){edges++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,label]});}}
 }
 return {states:seen.size,edges,stopChecks,violation:null};
}
test('bounded mailbox conservation, independent STOP and physical drain',()=>{
 for(const capacity of [1,2,3,4]){
  const r=mailboxModel(capacity);
  assert.equal(r.violation,null);
  assert.ok(r.stopChecks>0);
 }
});
test('three weakened rules yield reachable violations',()=>{
 for(const mutant of ['shared-lane','early-retire','late-admit'])
  assert.ok(mailboxModel(2,mutant).violation,mutant);
});
