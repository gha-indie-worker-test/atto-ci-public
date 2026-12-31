// HOST_ONLY SC abstraction of one registrar and one owner reset; not a C11 or implementation proof.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyGenerationEntryFence(){
  // Serialized atomics (SC abstraction); one register invocation and one owner reset.
  // reg: 0 idle, 1 entered, 2 snapshot, 3 claimed, 4 accounted, 5 finished, 6 exited.
  const initial={generation:1,open:true,arm:"empty",active:0,pins:0,reg:0,snapshot:0,owner:0};
  const events=["enter","snapshot","claim","account","finish","seal","reset","exit"];
  function step(s,e,guarded){
    const n={...s};
    switch(e){
      case "enter":
        if(s.reg===0){n.reg=1;if(guarded)n.pins++;}
        break;
      case "snapshot":
        if(s.reg===1){if(!s.open)n.reg=5;else{n.snapshot=s.generation;n.reg=2;}}
        break;
      case "claim":
        if(s.reg===2){if(s.arm==="empty"){n.arm="registering";n.reg=3;}else n.reg=5;}
        break;
      case "account":
        if(s.reg===3){n.active++;n.reg=4;}
        break;
      case "finish":
        if(s.reg===4){if(s.snapshot!==s.generation||!s.open){n.arm="detached";n.active--;}else n.arm="registered";n.reg=5;}
        break;
      case "seal":
        if(s.owner===0){n.open=false;n.owner=1;if(s.arm==="registered"){n.arm="detached";n.active--;}}
        break;
      case "reset":
        if(s.owner===1&&s.active===0&&(!guarded||s.pins===0)){n.owner=2;n.generation=2;n.open=true;n.arm="empty";}
        break;
      case "exit":
        if(s.reg===5){n.reg=6;if(guarded)n.pins--;}
        break;
    }
    return n;
  }
  const violations=(s,n,e)=>{
    const v=[];
    if(e==="claim"&&s.reg===2&&n.reg===3&&s.snapshot!==s.generation)v.push("stale-claim");
    if(e==="finish"&&s.reg===4&&s.snapshot!==s.generation&&n.arm!==s.arm)v.push("stale-cleanup");
    if(n.active<0||n.pins<0)v.push("negative-accounting");
    if(e==="reset"&&n.generation!==s.generation&&s.reg>=3&&s.reg<=4)v.push("reset-with-unaccounted-claim");
    return v;
  };
  function explore(guarded){
    const q=[[initial,[]]],seen=new Set(),witness={};let transitions=0;
    for(let i=0;i<q.length;i++){
      const [s,path]=q[i],key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
      for(const e of events){
        const n=step(s,e,guarded);transitions++;
        for(const v of violations(s,n,e))if(!witness[v])witness[v]=[...path,e];
        if(!seen.has(JSON.stringify(n)))q.push([n,[...path,e]]);
      }
    }
    return {states:seen.size,transitions,witness};
  }
  const legacy=explore(false),guarded=explore(true);
  for(const v of ["stale-claim","stale-cleanup","reset-with-unaccounted-claim"])if(!legacy.witness[v])throw Error("missing witness "+v);
  if(Object.keys(guarded.witness).length)throw Error("guarded violation "+JSON.stringify(guarded));
  return {legacy,guarded};
}
test('entry fence prevents stale registration from corrupting reset generation',()=>{const r=verifyGenerationEntryFence();assert.deepEqual(Object.keys(r.guarded.witness),[]);assert.equal(Object.keys(r.legacy.witness).length,3);console.log(JSON.stringify(r));});
