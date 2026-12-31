// Bounded, sequential reference transition model; not a backend execution receipt.
function checkLifecycle(mutant = "none") {
  const initial = {epoch:1, phase:0, gen:0, alloc:false, pin:false, callback:false, turn:0, frame:0, scratchGen:0};
  const ops = ["alloc","free","pin","unpin","callback","complete","enter","suspend","resume","finish","stop","reclaim","restart"];
  const key = s => JSON.stringify(s);
  function step(s, op) {
    const n = {...s};
    if (op==="alloc" && s.phase===0 && !s.alloc && (s.gen<2 || mutant==="wrap")) {n.alloc=true;n.gen=s.gen===2?1:s.gen+1;}
    else if(op==="free" && s.alloc && !s.pin && !s.callback) n.alloc=false;
    else if(op==="pin" && s.phase===0 && s.alloc && !s.pin) n.pin=true;
    else if(op==="unpin" && s.pin) n.pin=false;
    else if(op==="callback" && s.phase===0 && s.alloc && !s.callback) n.callback=true;
    else if(op==="complete" && s.callback) n.callback=false;
    else if(op==="enter" && s.phase===0 && s.frame===0 && s.turn<2 && s.scratchGen<4) {n.turn++;n.frame=1;n.scratchGen++;}
    else if(op==="suspend" && s.phase===0 && s.frame===1) n.frame=2;
    else if(op==="resume" && s.phase===0 && s.frame===2 && s.scratchGen<4) {n.frame=1;if(mutant!=="scratch-revival")n.scratchGen++;}
    else if(op==="finish" && s.frame!==0) n.frame=0;
    else if(op==="stop" && s.phase===0) n.phase=1;
    else if(op==="reclaim" && s.phase===1 && !s.pin && (!s.callback || mutant==="early-reclaim") && s.frame===0) {n.phase=2;n.alloc=false;}
    else if(op==="restart" && s.phase===2 && s.epoch<2) return {...initial,epoch:s.epoch+1};
    else return null;
    return n;
  }
  function heap(s, owner, t) {
    return s.phase!==2 && s.alloc && (owner===t.owner||mutant==="origin") && (s.epoch===t.epoch||mutant==="epoch") && (s.gen===t.id||mutant==="generation");
  }
  function scratch(s, owner, t) {
    return s.phase!==2 && (s.frame===1 || (mutant==="scratch" && s.frame===2)) && owner===t.owner && s.epoch===t.epoch && s.scratchGen===t.id;
  }
  const fail=(why,s,op)=>{throw Error(JSON.stringify({why,s,op}));};
  const queue=[initial], seen=new Set([key(initial)]);
  let transitions=0, denied=0, referenceChecks=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    if(s.phase===2&&(s.alloc||s.pin||s.callback||s.frame)) fail("reclaimed with live holders",s);
    if((s.pin||s.callback)&&!s.alloc) fail("dangling physical holder",s);
    for(const owner of [0,1]) for(const foreign of [0,1]) for(const epoch of [1,2]) for(const id of [1,2,3,4]){
      const t={owner:foreign,epoch,id};
      const expectedHeap=s.alloc&&s.phase!==2&&JSON.stringify([owner,s.epoch,s.gen])===JSON.stringify([foreign,epoch,id]);
      const expectedScratch=s.phase!==2&&s.frame===1&&JSON.stringify([owner,s.epoch,s.scratchGen])===JSON.stringify([foreign,epoch,id]);
      if(heap(s,owner,t)!==expectedHeap) fail("heap provenance mismatch",s,t);
      if(scratch(s,owner,t)!==expectedScratch) fail("scratch lifetime mismatch",s,t);
      referenceChecks+=2;
    }
    for(const op of ops){
      const n=step(s,op);
      if(!n){denied++;continue;}
      transitions++;
      if(n.epoch===s.epoch&&n.gen<s.gen) fail("allocation generation regressed",s,op);
      if(n.phase===2&&(s.pin||s.callback||s.frame)) fail("reclaim before quiescence",s,op);
      if(s.phase!==0&&["alloc","pin","callback","enter","resume"].includes(op)) fail("new admission after STOP",s,op);
      if(["enter","resume"].includes(op)&&n.scratchGen<=s.scratchGen) fail("scratch token revalidated",s,op);
      const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n);}
    }
  }
  return {states:queue.length,transitions,denied,referenceChecks};
}
const baseline=checkLifecycle();
const expected={"states":1016,"transitions":2876,"denied":10332,"referenceChecks":65024};
if(JSON.stringify(baseline)!==JSON.stringify(expected)) throw Error("baseline inventory changed");
const expectedWhy={"wrap":"allocation generation regressed","early-reclaim":"reclaim before quiescence","origin":"heap provenance mismatch","epoch":"heap provenance mismatch","generation":"heap provenance mismatch","scratch":"scratch lifetime mismatch","scratch-revival":"scratch token revalidated"};
for(const m of Object.keys(expectedWhy)){let e;try{checkLifecycle(m)}catch(err){e=err}if(!e||JSON.parse(e.message).why!==expectedWhy[m])throw Error("unexpected mutant outcome "+m);console.log(m+": "+e.message)}
console.log(JSON.stringify({...baseline,mutantsKilled:Object.keys(expectedWhy).length}));
