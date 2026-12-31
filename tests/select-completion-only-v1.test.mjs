// HOST_ONLY: finite abstract transition model, not compiler or scheduler proof.
// Assumes one serialized arbiter and one completion observer. Post-commit cancellation
// is abstracted as a no-op: the real cancellation/result race is a separate obligation.
// A successful owned value has an observable drop; storage itself is unobservable.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifySelectCompletion() {
  const events=["offer0","offer1","cancel","ok","fault","resume"];
  const initial=()=>({phase:"pending",winner:-1,slots:0,owned:0,trace:[]});
  const clone=s=>({...s,trace:[...s.trace]});
  function step(s,event,mode,mutant="") {
    const n=clone(s);
    const emit=x=>n.trace.push(x);
    if(event.startsWith("offer") && (n.phase==="pending" || (mutant==="double_commit"&&n.phase==="committed"))) {
      n.winner=Number(event.slice(-1));n.phase="committed";
      emit("consume:"+n.winner);
    } else if(event==="cancel" && n.phase==="pending") {
      n.phase="cancelled";emit("retire");emit("cancel");
    } else if(event==="cancel" && n.phase==="committed" && mutant==="rollback") {
      n.phase="cancelled";emit("rollback");
    } else if(n.phase==="committed" && (event==="ok"||event==="fault")) {
      emit("arm_effect");
      if(event==="fault") {
        n.phase="fault";if(mutant!=="swallow_fault")emit("fault");else n.phase="ok";
      } else {
        n.phase="ok";n.owned=1;
        if(mode==="value")n.slots=1;
      }
      emit("retire");
    } else if(event==="resume" && (n.phase==="ok"||n.phase==="fault"||(mutant==="early_resume"&&n.phase==="pending"))) {
      if(n.owned){if(mutant!=="skip_drop")emit("drop");n.owned=0;}
      n.slots=0;emit("resume:"+n.phase);n.phase="done";
    }
    return n;
  }
  const visible=s=>JSON.stringify([s.phase,s.winner,s.owned,s.trace]);
  function explore(mutant="") {
    const queue=[[initial(),initial(),[]]],seen=new Set();let transitions=0;
    for(let i=0;i<queue.length;i++){
      const [a,b,path]=queue[i];const key=JSON.stringify([a,b]);
      if(seen.has(key))continue;seen.add(key);
      if(visible(a)!==visible(b))return {witness:path,states:seen.size,transitions};
      if(b.slots!==0)throw Error("completion-only allocated slot");
      if(a.trace.filter(x=>x.startsWith("consume:")).length>1)throw Error("reference double commit");
      if(a.trace.filter(x=>x==="drop").length>1)throw Error("reference double drop");
      for(const e of events){transitions++;queue.push([step(a,e,"value"),step(b,e,"completion",mutant),[...path,e]]);}
    }
    return {states:seen.size,transitions,witness:null};
  }
  const base=explore();if(base.witness)throw Error("equivalence failed");
  const controls={};for(const m of ["double_commit","rollback","swallow_fault","early_resume","skip_drop"]){const x=explore(m);if(!x.witness)throw Error("undetected mutant "+m);controls[m]=x.witness;}
  return {base,controls};
}
test('completion-only preserves abstract visible trace; mutation witnesses', () => {
  const r = verifySelectCompletion();
  assert.equal(r.base.witness, null);
  assert.equal(Object.keys(r.controls).length, 5);
  console.log(JSON.stringify(r));
});
