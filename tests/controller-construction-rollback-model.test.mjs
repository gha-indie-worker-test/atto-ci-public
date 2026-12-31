// Host-only bounded transaction model; no compiler refinement or physical cleanup claim.
import test from 'node:test';
import assert from 'node:assert/strict';
function constructorCleanupModel(fault=""){
  const actions=["init_a","init_b","init_c","fail","cancel","commit","drop"];
  const seed={phase:"build",init:"",cleanup:"",oldDrops:0,oldLive:true};
  const seen=new Set([JSON.stringify(seed)]), q=[seed];let accepted=0,rejected=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];
    for(const action of actions){
      const t={...s};let ok=false;
      if(action.startsWith("init_")&&s.phase==="build"){
        const field=action.at(-1);
        if(!s.init.includes(field)){t.init+=field;ok=true;}
      }else if(["fail","cancel"].includes(action)&&s.phase==="build"){
        t.phase="aborted";t.cleanup=fault==="forward_cleanup"?s.init:[...s.init].reverse().join("");
        if(fault==="drop_uninit")t.cleanup+="x";
        if(fault==="lose_old"){t.oldLive=false;t.oldDrops++;}
        ok=true;
      }else if(action==="commit"&&s.phase==="build"&&(s.init.length===3||fault==="partial_commit")){
        t.phase="committed";t.oldLive=false;t.oldDrops++;ok=true;
      }else if(action==="drop"&&s.phase==="committed"){
        t.phase="dropped";t.cleanup=[...s.init].reverse().join("");if(fault==="double_drop")t.oldDrops++;ok=true;
      }
      if(!ok){rejected++;continue;}accepted++;
      if(["committed","dropped"].includes(t.phase)&&t.init.length!==3)throw Error("partial commit");
      if(["build","aborted"].includes(t.phase)&&(!t.oldLive||t.oldDrops!==0))throw Error("old owner lost before commit");
      if(["committed","dropped"].includes(t.phase)&&(t.oldLive||t.oldDrops!==1))throw Error("old owner not disposed exactly once");
      if(["aborted","dropped"].includes(t.phase)&&t.cleanup!==[...t.init].reverse().join(""))throw Error("cleanup order or membership");
      if(["build","committed"].includes(t.phase)&&t.cleanup!=="")throw Error("premature cleanup");
      const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);}
    }
  }
  return {states:seen.size,accepted,rejected};
}

test('exhaust replacement, initialization and rollback transitions',()=>assert.deepEqual(constructorCleanupModel(),{"states":44,"accepted":59,"rejected":249}));
test('five transactional cleanup mutations are detected',()=>{
  assert.throws(()=>constructorCleanupModel("forward_cleanup"), /cleanup order or membership/);
  assert.throws(()=>constructorCleanupModel("drop_uninit"), /cleanup order or membership/);
  assert.throws(()=>constructorCleanupModel("lose_old"), /old owner lost before commit/);
  assert.throws(()=>constructorCleanupModel("partial_commit"), /partial commit/);
  assert.throws(()=>constructorCleanupModel("double_drop"), /old owner not disposed exactly once/);
});
