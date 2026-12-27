// SOURCE-FREE abstract finite model; not compiler, runtime or guest proof.
// Enumerates all eight Boolean admission predicates and independently weakens each.
// Lifecycle abstraction: one actor, two upgrades, at most two pins, one immutable
// shared binding, no message/heap/FFI model. Interleavings are abstract atomic actions.
// Do not count this as production parity or authenticated execution evidence.
import test from 'node:test';
import assert from 'node:assert/strict';

function admit(x, omit="") {
  const gates={actor:x.actor,authorized:x.authorized,profile:x.profile,closure:x.closure,sharedPinned:x.sharedPinned,compatible:x.compatible,drained:x.drained,expectedGeneration:x.expectedGeneration};
  return Object.entries(gates).every(([k,v])=>k===omit||v===true);
}

function verifyAdmission() {
  const keys=["actor","authorized","profile","closure","sharedPinned","compatible","drained","expectedGeneration"];
  let rows=0,accepted=0;
  for(let mask=0;mask<2**keys.length;mask++){
    const input=Object.fromEntries(keys.map((k,i)=>[k,Boolean(mask&(1<<i))]));
    const outcome=admit(input);
    if(outcome!==keys.every(k=>input[k]===true))throw Error("incorrect admission");
    if(outcome)accepted++;
    rows++;
  }
  let killed=0;
  for(const k of keys){
    const x=Object.fromEntries(keys.map(key=>[key,key!==k]));
    if(admit(x)||!admit(x,k))throw Error("missing independent gate witness "+k);
    killed++;
  }
  for(const k of keys){
    const x=Object.fromEntries(keys.map(key=>[key,true]));delete x[k];
    if(admit(x))throw Error("missing evidence admitted "+k);
    x[k]="true";if(admit(x))throw Error("nonboolean evidence admitted "+k);
  }
  return {rows,accepted,killed,malformed:keys.length*2};
}

function transition(s, action, target="actor") {
  if(action==="link"){
    // Normal dependency admission can occur at a qualified load point,
    // but this abstract model only records a link, never a live rebind.
    return s.linked?s:{...s,linked:true};
  }
  if(action==="stage"){
    if(target!=="actor"||s.phase!=="running"||s.generation>=3)return s;
    return {...s,phase:"staged",candidate:s.generation+1};
  }
  if(action==="pin")return s.phase==="running"&&s.pins<2?{...s,pins:s.pins+1}:s;
  if(action==="unpin")return s.pins?{...s,pins:s.pins-1}:s;
  if(action==="abort")return s.phase==="staged"?{...s,phase:"running",candidate:0}:s;
  if(action==="commit"){
    if(target!=="actor"||s.phase!=="staged"||s.pins!==0||s.candidate!==s.generation+1)return s;
    return {...s,phase:"running",generation:s.candidate,candidate:0};
  }
  return s;
}

function verifyTransitions() {
  const initial={phase:"running",generation:1,candidate:0,pins:0,linked:false,sharedBinding:"immutable-v1",actorId:"actor-1"};
  const actions=[["link"],["stage"],["stage","nonactor"],["pin"],["unpin"],["abort"],["commit"],["commit","nonactor"]];
  const seen=new Map([[JSON.stringify(initial),initial]]),queue=[initial];let edges=0,published=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    for(const [a,t] of actions){
      const n=transition(s,a,t);edges++;
      if(n.sharedBinding!==initial.sharedBinding||n.actorId!==initial.actorId)throw Error("stable identity/binding changed");
      if(n.generation!==s.generation){
        published++;
        if(a!=="commit"||t==="nonactor"||s.phase!=="staged"||s.pins!==0||n.generation!==s.generation+1)throw Error("invalid publication");
      }
      if((a==="link"||a==="abort"||t==="nonactor")&&n.generation!==s.generation)throw Error("nonupgrade published");
      if(t==="nonactor"&&n!==s)throw Error("nonactor changed live state");
      if(n.phase==="staged"&&n.candidate!==n.generation+1)throw Error("invalid candidate");
      if(n.phase==="running"&&n.candidate!==0)throw Error("leaked candidate");
      const key=JSON.stringify(n);if(!seen.has(key)){seen.set(key,n);queue.push(n);}
    }
  }
  if(published===0)throw Error("vacuous publication model");
  return {states:seen.size,edges,published};
}

test('all admission valuations and independent omitted-gate counterexamples',()=>{
  assert.deepEqual(verifyAdmission(),{"rows":256,"accepted":1,"killed":8,"malformed":16});
});
test('exhaustive reachable-state exploration of actor-only publication',()=>{
  assert.deepEqual(verifyTransitions(),{"states":30,"edges":240,"published":4});
});
