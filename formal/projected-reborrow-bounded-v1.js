// Run: node formal/projected-reborrow-bounded-v1.js
// Proposed abstract semantics only; not a ratified language rule or compiler proof.
function verifyProjectionReborrows(){
  // MODEL_ONLY: two disjoint abstract fields, three ordered lexical loan slots.
  // No dynamic alias analysis, generation reuse, suspension or concurrency.
  const N=3,masks=[1,2,3],modes=["R","W"],key=s=>JSON.stringify(s);
  const overlap=(a,b)=>(a&b)!==0, contains=(a,b)=>(a&b)===b;
  const ancestor=(s,a,b)=>{for(let k=s[b]?.parent??-1;k>=0;k=s[k]?.parent??-1){if(k===a)return true;}return false;};
  const conflict=(a,b)=>overlap(a.mask,b.mask)&&(a.mode==="W"||b.mode==="W");
  const actions=[];
  for(let i=0;i<N;i++){
    for(let parent=-1;parent<i;parent++)for(const mask of masks)for(const mode of modes)actions.push({kind:"acquire",i,parent,mask,mode});
    actions.push({kind:"release",i});
    for(const mask of masks)for(const mode of modes)actions.push({kind:"access",i,mask,mode});
  }
  function transition(s,a,mutant=""){
    const t=s.slice(),r=s[a.i];
    if(a.kind==="acquire"){
      if(r)return null;
      if(a.parent>=0){const p=s[a.parent];if(!p||(!contains(p.mask,a.mask)&&mutant!=="widen")||(p.mode==="R"&&a.mode==="W"&&mutant!=="escalate"))return null;}
      for(let j=0;j<N;j++){
        const v=s[j];if(!v)continue;
        if(a.parent>=0&&(j===a.parent||ancestor(s,j,a.parent)))continue;
        if(conflict(v,a)&&mutant!=="overlap")return null;
      }
      t[a.i]={parent:a.parent,mask:a.mask,mode:a.mode};
    }else if(a.kind==="release"){
      if(!r||(s.some(v=>v?.parent===a.i)&&mutant!=="orphan"))return null;
      t[a.i]=null;
    }else if(a.kind==="access"){
      if(!r||!contains(r.mask,a.mask)||(r.mode==="R"&&a.mode==="W"))return null;
      // Proposed conservative freeze: overlapping descendant loans prevent
      // ancestor writes, and exclusive descendants prevent ancestor reads.
      if(mutant!=="unfrozen"&&s.some((v,j)=>v&&ancestor(s,a.i,j)&&conflict(v,a)))return null;
    }else throw Error("unknown action");
    return t;
  }
  function invariant(s){
    for(let i=0;i<N;i++){
      const a=s[i];if(!a)continue;
      if(!masks.includes(a.mask)||!modes.includes(a.mode)||a.parent<-1||a.parent>=i)return false;
      if(a.parent>=0){const p=s[a.parent];if(!p||!contains(p.mask,a.mask)||(p.mode==="R"&&a.mode==="W"))return false;}
      for(let j=i+1;j<N;j++){const b=s[j];if(b&&!ancestor(s,i,j)&&conflict(a,b))return false;}
    }
    return true;
  }
  function expected(s,a){
    const t=s.slice(),r=s[a.i];
    if(a.kind==="acquire"){if(r)return null;t[a.i]={parent:a.parent,mask:a.mask,mode:a.mode};return invariant(t)?t:null;}
    if(!r)return null;
    if(a.kind==="release"){t[a.i]=null;return invariant(t)?t:null;}
    if(a.kind==="access"){
      if(!contains(r.mask,a.mask)||(r.mode==="R"&&a.mode==="W"))return null;
      // Access oracle inserts a virtual child and checks conflict against
      // all incomparable live loans, rather than only descendants.
      const virtual=[...s,{parent:a.i,mask:a.mask,mode:a.mode}],index=virtual.length-1;
      for(let i=0;i<N;i++){const v=s[i];if(v&&!ancestor(virtual,i,index)&&conflict(v,a))return null;}
      return t;
    }
    throw Error("unknown action");
  }
  const initial=Array(N).fill(null),queue=[initial],seen=new Set([key(initial)]);
  let transitions=0,accepted=0,denied=0;
  const mutants=["overlap","widen","escalate","orphan","unfrozen"],witnesses={};
  for(let cursor=0;cursor<queue.length;cursor++){
    const s=queue[cursor];if(!invariant(s))throw Error("invalid reachable state");
    for(const a of actions){
      transitions++;
      const e=expected(s,a),t=transition(s,a);
      if(key(e)!==key(t)||(t&&!invariant(t)))throw Error(JSON.stringify({s,a,e,t}));
      if(t){accepted++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}}else denied++;
      for(const mutant of mutants){if(witnesses[mutant])continue;const m=transition(s,a,mutant);if(key(m)!==key(e))witnesses[mutant]={state:s,action:a,expected:e,mutant:m};}
    }
  }
  if(Object.keys(witnesses).length!==mutants.length||!accepted||!denied)throw Error("vacuous test");
  return {classification:"MODEL_ONLY",states:queue.length,actions:actions.length,transitions,accepted,denied,violations:0,mutants:Object.keys(witnesses),witnesses};
}
console.log(JSON.stringify(verifyProjectionReborrows(), null, 2));
