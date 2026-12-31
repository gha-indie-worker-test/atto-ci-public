// Bounded COW ABA/reuse reference. Atomic validation+pin, two reusable slots,
// two readers, four monotonic generations, fail-closed exhaustion. No real
// allocator, weak-memory or lock-free implementation guarantee.
function explore(mode="correct"){
  // Two reusable slots, two readers, four monotonically tagged publications.
  // Reader descriptors: null, [slot, generation, pinned]. Page generation 0 = free.
  const start={root:0,gen:1,pages:[1,0],readers:[null,null]};
  const nodes=[{s:start,prev:-1,action:"initial"}],seen=new Set([JSON.stringify(start)]);
  let edges=0,blocked=0,reuse=0,retries=0,exhausted=0,bad=null;
  function add(s,prev,action){
    edges++;
    let error=s.pages[s.root]!==s.gen?"published root invalid":null;
    for(const r of s.readers)if(r&&r[2]&&s.pages[r[0]]!==r[1])error="pinned reader lost original generation";
    if(error){const trace=[action];while(prev>=0){trace.push(nodes[prev].action);prev=nodes[prev].prev}bad={error,trace:trace.reverse(),state:s};return}
    const key=JSON.stringify(s);if(!seen.has(key)){seen.add(key);nodes.push({s,prev,action})}
  }
  for(let i=0;i<nodes.length&&!bad;i++){
    const s=nodes[i].s,{root,gen,pages,readers}=s;
    const other=1-root;
    if(!pages[other]){
      if(gen<4){const next=pages.slice();next[other]=gen+1;if(gen>=2)reuse++;add({...s,root:other,gen:gen+1,pages:next},i,`publish slot ${other} generation ${gen+1}`)}
      else exhausted++;
    }
    if(pages[other]){
      if(readers.some(r=>r&&r[0]===other&&r[2])&&mode!=="ignore_pin")blocked++;
      else{const next=pages.slice();next[other]=0;add({...s,pages:next},i,`reclaim slot ${other}`)}
    }
    for(let reader=0;reader<2&&!bad;reader++){
      const r=readers[reader];
      const set=(next,action)=>{const rs=readers.slice();rs[reader]=next;add({...s,readers:rs},i,`reader ${reader}: ${action}`)};
      if(!r)set([root,gen,false],"load tagged root");
      else if(!r[2]){
        // Tag wrap mutant models two encoded tag values while ghost generation
        // still tracks the true allocation identity.
        const match=r[0]===root&&(mode==="slot_only"||(mode==="wrap_tag"?r[1]%2===gen%2:r[1]===gen));
        if(match)set([r[0],r[1],true],"validate and pin");
        else{retries++;set(null,"root changed, retry")}
      }else set(null,"release pin");
    }
  }
  return {states:nodes.length,edges,blocked,reuse,retries,exhausted,bad};
}
function verify(){
  const baseline=explore();
  if(baseline.bad||!baseline.blocked||!baseline.reuse||!baseline.retries||!baseline.exhausted)throw Error("baseline/coverage failure");
  const mutants={};
  for(const mode of ["slot_only","wrap_tag","ignore_pin"]){const r=explore(mode);if(!r.bad)throw Error("undetected "+mode);mutants[mode]=r.bad}
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
