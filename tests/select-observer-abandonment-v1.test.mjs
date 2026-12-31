// HOST_ONLY bounded safety exploration; no real scheduler or backend refinement claim.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyAbandonedSelect() {
  // Conditional routing profile, not a normative cancellation ABI:
  // committed work finishes independently; unobserved faults are supervised.
  const modes=["await-discard","detached"];
  const phases=["pending","committed","success","fault","cancelled","done"];
  const initial=(mode,g=0)=>({mode,g,phase:"pending",winner:-1,attached:mode==="await-discard",retired:false,
    commits:0,effects:0,drop:0,caller:0,callerFault:0,supervisorFault:0,cancelNotice:0,outcome:"none"});
  const actions=["offer0","offer1","finishOk","finishFault","abandon","deliver","retire","rearm"];
  function step(s,event,g,mutant=""){
    const n={...s};
    if(g!==s.g&&mutant!=="ignore-generation")return n;
    if(event.startsWith("offer")&&(s.phase==="pending"||(mutant==="double-commit"&&s.phase==="committed"))){
      n.phase="committed";n.winner=Number(event.slice(-1));n.commits++;
    }else if(event==="abandon"&&s.attached&&s.phase!=="done"){
      n.attached=false;n.cancelNotice++;
      if(s.phase==="pending"){n.phase="cancelled";n.outcome="cancel";}
      else if(mutant==="rollback"&&s.phase==="committed"){n.phase="cancelled";n.outcome="cancel";n.commits=0;n.winner=-1;}
    }else if(s.phase==="committed"&&(event==="finishOk"||event==="finishFault")){
      n.effects++;n.phase=event==="finishOk"?"success":"fault";n.outcome=event==="finishOk"?"ok":"fault";
    }else if(event==="deliver"&&(s.phase==="success"||s.phase==="fault")){
      if(s.phase==="success"&&mutant!=="skip-drop")n.drop++;
      if(s.attached||mutant==="wake-abandoned"){n.caller++;if(s.phase==="fault")n.callerFault++;}
      else if(s.phase==="fault"&&mutant!=="swallow-fault")n.supervisorFault++;
      n.phase="done";
    }else if(event==="retire"&&["success","fault","cancelled","done"].includes(s.phase)){
      n.retired=true;
    }else if(event==="rearm"&&s.g===0&&(s.phase==="done"||s.phase==="cancelled")&&(s.retired||mutant==="early-rearm")){
      return initial(s.mode,1);
    }
    return n;
  }
  function violation(s,n,event,g){
    if(g!==s.g&&JSON.stringify(s)!==JSON.stringify(n))return "stale event changed generation";
    if(n.g!==s.g){
      if(!s.retired||!["done","cancelled"].includes(s.phase)||n.g!==s.g+1)return "rearm before terminal physical retirement";
      return null;
    }
    if(!phases.includes(n.phase)||n.commits>1||n.effects>n.commits||n.drop>1||n.caller>1||n.callerFault+n.supervisorFault>1||n.cancelNotice>1)return "counter invariant";
    if(n.commits<s.commits||(s.commits===1&&n.winner!==s.winner))return "commit rollback/retarget";
    if((n.mode==="detached"||!n.attached)&&n.caller!==0)return "resume of detached or abandoned caller";
    if(n.phase==="cancelled"&&(n.commits!==0||n.effects!==0||n.caller!==0))return "precommit cancellation consumed data";
    if(n.phase==="done"){
      if(n.effects!==1||n.commits!==1)return "terminal without committed body";
      if(n.outcome==="ok"&&(n.drop!==1||n.callerFault+n.supervisorFault!==0))return "successful value not disposed exactly once";
      if(n.outcome==="fault"&&(n.drop!==0||n.callerFault+n.supervisorFault!==1))return "fault lost or duplicated";
      if(n.outcome==="fault"&&((n.attached&&n.callerFault!==1)||(!n.attached&&n.supervisorFault!==1)))return "incorrect error route";
    }
    if(n.retired&&["pending","committed"].includes(n.phase))return "early retirement";
    return null;
  }
  function explore(mutant=""){
    const queue=modes.map(mode=>[initial(mode),[]]);const seen=new Set();let transitions=0;
    for(let i=0;i<queue.length;i++){
      const [s,path]=queue[i],key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
      for(const event of actions)for(const g of [0,1]){
        const n=step(s,event,g,mutant);transitions++;
        const v=violation(s,n,event,g);const witness=[...path,[event,g]];
        if(v)return {states:seen.size,transitions,violation:v,witness};
        if(!seen.has(JSON.stringify(n)))queue.push([n,witness]);
      }
    }
    return {states:seen.size,transitions,violation:null};
  }
  const base=explore();if(base.violation)throw Error(JSON.stringify(base));
  const controls={};for(const m of ["double-commit","rollback","skip-drop","swallow-fault","wake-abandoned","early-rearm","ignore-generation"]){const r=explore(m);if(!r.violation)throw Error("surviving mutant "+m);controls[m]={violation:r.violation,witness:r.witness};}
  return {base,controls};
}
test('conditional abandonment profile preserves commit, disposition, generation and retirement',()=>{const r=verifyAbandonedSelect();assert.deepEqual(r.base,{states:116,transitions:1856,violation:null});assert.equal(Object.keys(r.controls).length,7);console.log(JSON.stringify(r));});
