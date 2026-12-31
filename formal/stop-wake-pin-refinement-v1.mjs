// Bounded serialized STOP/WAKE reference; no actual concurrency or scheduler fairness claim.
function checkStopWake() {
  const assert=(p,m)=>{if(!p)throw Error(m)};
  const initial=()=>({g:0,stop:false,terminal:false,slots:[{w:0,e:0},{w:0,e:0}]});
  const key=s=>JSON.stringify(s);
  const ops=[];
  for(let g=0;g<2;g++)for(let i=0;i<2;i++)for(const k of ["reserve","publish","claim","release","finish"])ops.push({k,g,i});
  ops.push({k:"stop"},{k:"terminal"},{k:"restart"});
  // w: 0 unused, 1 pending, 2 ready, 3 claimed, 4 revoked, 5 completed.
  // e: external producer pin. One reservation per slot per generation.
  function step(s,o,mut="") {
    let t=JSON.parse(key(s)),a=t.slots[o.i];
    if(o.k==="stop"){if(s.stop)return s;t.stop=true;for(const x of t.slots)if(x.w===1||x.w===2||(mut==="dropClaim"&&x.w===3))x.w=4;return t;}
    if(o.k==="terminal"){if(!s.stop||s.terminal||s.slots.some(x=>[1,2,3].includes(x.w)||(mut!=="ignoreExternal"&&x.e)))return s;t.terminal=true;return t;}
    if(o.k==="restart"){if(!s.terminal||s.g===1)return s;return {...initial(),g:s.g+1};}
    if((o.g!==s.g&&mut!=="stale")||s.terminal)return s;
    switch(o.k){
      case "reserve":if((s.stop&&mut!=="admitAfterStop")||a.w!==0)return s;a.w=1;a.e=1;break;
      case "publish":if(s.stop||a.w!==1||!a.e)return s;a.w=2;break;
      case "claim":if((s.stop&&mut!=="claimAfterStop")||a.w!==2)return s;a.w=3;break;
      case "release":if(!a.e||a.w===1)return s;a.e=0;break;
      case "finish":if(a.w!==3)return s;a.w=5;break;
      default:throw Error("bad operation");
    }
    return t;
  }
  const rank=s=>s.slots.reduce((n,x)=>n+x.e+([1,2,3].includes(x.w)?1:0),0);
  function invariant(s,t,o){
    if(o.g!==undefined&&o.g!==s.g)assert(key(s)===key(t),"stale generation");
    if(s.stop&&o.k!=="restart"){
      assert(t.stop,"stop monotonic");
      assert(rank(t)<=rank(s),"shutdown obligation increase");
      for(let i=0;i<2;i++){
        if(s.slots[i].w===0)assert(t.slots[i].w===0,"admit after stop");
        if(s.slots[i].w!==3)assert(t.slots[i].w!==3,"claim after stop");
      }
    }
    if(o.k==="stop")for(let i=0;i<2;i++)if(s.slots[i].w===3)assert(t.slots[i].w===3,"claimed wake lost");
    if(t.terminal)assert(t.stop&&rank(t)===0,"premature terminal");
    if(t.g!==s.g)assert(s.terminal&&rank(s)===0&&t.g===s.g+1,"premature restart");
    if(o.k==="finish"&&key(s)!==key(t))assert(s.slots[o.i].w===3&&t.slots[o.i].w===5,"invalid finish");
    if(o.k==="release"&&key(s)!==key(t))assert(s.slots[o.i].e===1&&t.slots[o.i].e===0&&s.slots[o.i].w===t.slots[o.i].w,"release corrupts wake");
    if(s.stop&&rank(t)<rank(s))assert(["stop","finish","release"].includes(o.k),"unexpected discharge");
  }
  const start=initial(),queue=[start],seen=new Set([key(start)]),coverage=new Set();let transitions=0,productive=0;
  for(let j=0;j<queue.length;j++){
    const s=queue[j];
    for(const o of ops){
      const t=step(s,o);invariant(s,t,o);transitions++;
      if(key(s)!==key(t)){coverage.add(o.k);if(s.stop&&o.k!=="restart"&&rank(t)<rank(s))productive++;}
      if(!seen.has(key(t))){seen.add(key(t));queue.push(t);}
    }
  }
  assert(coverage.size===8&&productive>0&&queue.some(s=>s.g===1&&s.terminal),"vacuous coverage");
  // Each mutant must violate a transition assertion on a reachable unmutated pre-state.
  const mutants=["dropClaim","ignoreExternal","stale","admitAfterStop"];
  for(const m of mutants){let found=false;for(const s of queue){for(const o of ops){try{invariant(s,step(s,o,m),o);}catch(e){found=true;break;}}if(found)break;}assert(found,"undetected mutant "+m);}
  return {qualification:"MODEL_ONLY",states:seen.size,transitions,productive,operations:coverage.size,mutants:mutants.length};
}
console.log(JSON.stringify(checkStopWake()));
