// Bounded actor drain model: one admitted request, atomic events and abstract observer, no physical cleanup proof.
function verify(){
 // phase 0 starting, 1 ready, 2 draining, 3 closing, 4 done, 5 failed, 6 cancelled.
 // pc 0 await ready, 1 await reply, 2 observer, 3 after observer, 4 await DONE, 5 complete.
 const init={phase:0,pc:0,ready:false,reply:false,sent:0,callbacks:0,closes:0,terminations:0,reason:0,observed:0};
 const ops=["ready","resumeReady","reply","resumeReply","resumeObserver","cancel","fault","observerThrow","done","settle"];
 const terminal=p=>p>=4;
 const mutants=["resumeReadyAfterStop","resumeReplyAfterStop","closeAfterStop","overwriteReason"];
 function step(s,op,m){
  const t={...s};
  if(op==="ready"&&s.phase===0){t.phase=1;t.ready=true;}
  if(op==="resumeReady"&&s.pc===0&&s.ready){if(terminal(s.phase)&&m!=="resumeReadyAfterStop")t.pc=5;else{t.phase=2;t.pc=1;t.sent++;}}
  if(op==="reply"&&s.phase===2&&s.pc===1)t.reply=true;
  if(op==="resumeReply"&&s.pc===1&&s.reply){if(terminal(s.phase)&&m!=="resumeReplyAfterStop")t.pc=5;else{t.callbacks++;t.pc=3;}}
  if(op==="resumeObserver"&&s.pc===3){if(terminal(s.phase)&&m!=="closeAfterStop")t.pc=5;else{t.phase=3;t.pc=4;t.closes++;}}
  if((op==="cancel"||op==="fault")&&!terminal(s.phase)){t.phase=op==="cancel"?6:5;t.reason=op==="cancel"?2:3;t.terminations++;}
  if(op==="observerThrow"&&s.pc===3){if(!terminal(s.phase)){t.phase=5;t.reason=4;t.terminations++;}else if(m==="overwriteReason")t.reason=4;t.pc=5;}
  if(op==="done"&&s.phase===3&&s.pc===4){t.phase=4;t.reason=1;t.terminations++;}
  if(op==="settle"&&terminal(s.phase)){t.observed=s.reason;t.pc=5;}
  return t;
 }
 function check(s,t){
  if(terminal(s.phase)&&(t.phase!==s.phase||t.reason!==s.reason))return "terminal state or reason changed";
  if(terminal(s.phase)&&(t.sent!==s.sent||t.callbacks!==s.callbacks||t.closes!==s.closes))return "post-terminal work";
  if(t.terminations>1||t.sent>1||t.callbacks>1||t.closes>1)return "duplicate action";
  if(t.observed&&t.observed!==t.reason)return "observer disagrees with terminal reason";
  return null;
 }
 function explore(m){
  const q=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]);let transitions=0;const witness={done:false,readyRace:false,replyRace:false,observerRace:false};
  for(let i=0;i<q.length;i++){const {s,trace}=q[i];
   if(s.observed===1)witness.done=true;
   if(s.ready&&!s.sent&&s.observed===2)witness.readyRace=true;
   if(s.reply&&!s.callbacks&&s.observed===2)witness.replyRace=true;
   if(s.callbacks&&!s.closes&&s.observed===2)witness.observerRace=true;
   for(const op of ops){const t=step(s,op,m),err=check(s,t);transitions++;if(err)return {err,trace:[...trace,op]};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,op]});}}
  }return {states:seen.size,transitions,witness};
 }
 const baseline=explore("none");if(baseline.err||!Object.values(baseline.witness).every(Boolean))throw Error(JSON.stringify(baseline));
 const detected={};for(const m of mutants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}
 return {baseline,detected};
}
console.log(JSON.stringify(verify(),null,2));
