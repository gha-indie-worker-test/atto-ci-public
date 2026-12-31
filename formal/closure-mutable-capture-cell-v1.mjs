// Abstract bisimulation, not compiler refinement. Two nonconcurrent activations,
// each with two aliases of a mutable bool. Fixed stack slots replace independent
// heap cells; epoch checks are abstract lifetime obligations, not required runtime
// instrumentation. Begin/end model lexical lifetime and bounded slot reuse.
// No escaped handle, suspension, observable address identity, or foreign mutation
// is admitted. Invalid invocation is a model control, not a source-language API.
// Exhaust every reachable paired state and action, comparing visible state and
// results. Finite generation cap prevents wrap; arbitrary-length traces within
// this bounded state space are covered by reachability closure.
// Run: node formal/closure-mutable-capture-cell-v1.mjs
function verifyMutableCaptureCells(){
  // Two independent activations, each with two aliases of one mutable bool.
  // At most two generations; old handles are retained as invalid controls.
  const actions=[];
  for(let slot=0;slot<2;slot++){
    for(const op of ["begin","end","direct"])actions.push({slot,op});
    for(let epoch=1;epoch<=2;epoch++)for(let alias=0;alias<2;alias++)
      for(const op of ["read","flip"])actions.push({slot,epoch,alias,op});
  }
  const initial=()=>({epoch:[0,0],active:[false,false],heap:{}});
  function reference(s,a){
    const n=JSON.parse(JSON.stringify(s)),i=a.slot,k=i+":"+s.epoch[i];
    switch(a.op){
      case "begin":
        if(s.active[i]||s.epoch[i]===2)return [s,"deny"];
        n.epoch[i]++;n.active[i]=true;n.heap[i+":"+n.epoch[i]]=i;return [n,"ok"];
      case "end":
        if(!s.active[i])return [s,"deny"];
        n.active[i]=false;delete n.heap[k];return [n,"ok"];
      case "direct":
        if(!s.active[i])return [s,"deny"];
        n.heap[k]^=1;return [n,"ok"];
      default:
        if(!s.active[i]||s.epoch[i]!==a.epoch)return [s,"deny"];
        const key=i+":"+a.epoch;
        if(a.op==="flip")n.heap[key]^=1;
        return [n,n.heap[key]];
    }
  }
  const stackInit=()=>[0,1].map(()=>({gen:0,live:false,cell:0,shadow:0}));
  function optimized(s,a,mut=0){
    const n=s.map(x=>({...x})),i=a.slot,x=n[i],storage=n[mut===2?0:i];
    switch(a.op){
      case "begin":
        if(x.live||x.gen===2)return [s,"deny"];
        x.gen++;x.live=true;storage.cell=i;x.shadow=i;return [n,"ok"];
      case "end":
        if(!x.live)return [s,"deny"];
        x.live=false;return [n,"ok"];
      case "direct":
        if(!x.live)return [s,"deny"];
        storage.cell^=1;return [n,"ok"];
      default:
        if((!x.live&&mut!==4)||(x.gen!==a.epoch&&mut!==3))return [s,"deny"];
        const field=mut===1&&a.alias===1?"shadow":"cell";
        if(a.op==="flip")storage[field]^=1;
        return [n,storage[field]];
    }
  }
  const view=(s,t)=>s.epoch.every((g,i)=>g===t[i].gen&&s.active[i]===t[i].live&&(!s.active[i]||s.heap[i+":"+g]===t[i].cell));
  function explore(mut){
    const start={r:initial(),s:stackInit(),trace:[]};
    const key=(r,s)=>JSON.stringify([r,s]),seen=new Set([key(start.r,start.s)]),queue=[start];
    let checks=0,denials=0;
    for(let i=0;i<queue.length;i++){
      const {r,s,trace}=queue[i];
      for(const a of actions){
        const [rn,want]=reference(r,a),[sn,got]=optimized(s,a,mut);checks++;
        if(want==="deny")denials++;
        if(want!==got||!view(rn,sn))return {checks,states:seen.size,denials,trace:[...trace,a],want,got};
        const k=key(rn,sn);if(!seen.has(k)){seen.add(k);queue.push({r:rn,s:sn,trace:[...trace,a]});}
      }
    }
    return {checks,states:seen.size,denials};
  }
  const correct=explore(0),mutants=[1,2,3,4].map(explore);
  if(correct.trace||mutants.some(x=>!x.trace)||correct.denials===0||correct.states<10)throw Error("missing coverage");
  return {correct,mutants,actions:actions.length};
}
console.log(JSON.stringify(verifyMutableCaptureCells()));
