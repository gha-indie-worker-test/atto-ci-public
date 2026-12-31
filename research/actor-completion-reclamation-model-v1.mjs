// HOST_ONLY: exhaustive finite-state reference, not compiler/runtime or hardware proof.
// One allocation, one CPU agent, two GPU queues; one submission per agent.
function qualify() {
  // Finite abstraction: one allocation, three distinct agents (CPU, GPU queue A/B),
  // at most one operation per agent per lifetime. Independent physical debt bitmask.
  const initial = {owner:true,closed:false,logical:[0,0,0],physical:0,writes:0,finalized:0,freed:false};
  const bit=i=>1<<i;
  const next=(s,mutant)=>{
    const out=[];
    function add(label,patch){out.push([label,{...s,...patch}]);}
    if(s.owner&&!s.closed&&!s.freed)for(let i=0;i<3;i++)if(s.logical[i]===0){
      for(const mode of [1,2]){
        if(mutant!=="overlap"&&(mode===2?s.physical!==0:s.writes!==0))continue;
        const logical=s.logical.slice();logical[i]=mode;
        add(`submit ${i} ${mode===1?"read":"write"}`,{logical,physical:s.physical|bit(i),writes:s.writes|(mode===2?bit(i):0)});
      }
    }
    for(let i=0;i<3;i++){
      const l=s.logical[i];
      if(l===1||l===2){const logical=s.logical.slice();logical[i]=l+2;add(`cancel ${i}`,{logical});}
      if(s.physical&bit(i)){const logical=s.logical.slice();logical[i]=5;add(`complete ${i}`,{logical,physical:s.physical&~bit(i),writes:s.writes&~bit(i)});}
    }
    if(!s.closed)add("seal admission",{closed:true});
    if(s.owner)add("drop owner",{owner:false,closed:true});
    const settled=s.logical.every(l=>l===0||l>=3);
    if(!s.owner&&s.closed&&s.finalized===0&&(mutant==="cancel_is_completion"?settled:!s.physical))add("finalize",{finalized:1});
    if(mutant==="double_finalize"&&s.finalized===1&&!s.freed)add("finalize twice",{finalized:2});
    if(!s.owner&&!s.freed&&(mutant==="skip_finalization"?!s.physical:s.finalized===1&&!s.physical))add("reclaim",{freed:true});
    return out;
  };
  const invariant=s=>{
    if(s.writes&&(s.writes&(s.writes-1)||s.physical!==s.writes))return "conflicting access";
    if(s.finalized>1)return "double finalization";
    if(s.finalized&&(s.owner||s.physical||!s.closed))return "finalized with live obligation";
    if(s.freed&&(s.owner||s.physical||s.finalized!==1||!s.closed))return "premature reclamation";
    if(!s.owner&&!s.closed)return "admission reopened";
    for(let i=0;i<3;i++)if(Boolean(s.physical&bit(i))!==[1,2,3,4].includes(s.logical[i]))return "lost physical debt";
    return null;
  };
  function explore(mutant){
    const queue=[[initial,[]]],seen=new Set([JSON.stringify(initial)]);let edges=0,terminal=0;
    for(let k=0;k<queue.length;k++){
      const [s,path]=queue[k],error=invariant(s);
      if(error)return {error,path,states:seen.size,edges};
      const transitions=next(s,mutant);
      if(!transitions.length){terminal++;if(!s.freed)return {error:"non-reclaimed terminal",path};}
      for(const [label,t] of transitions){edges++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push([t,[...path,label]]);}}
    }
    return {states:seen.size,edges,terminal};
  }
  const baseline=explore("none");
  if(baseline.error||!baseline.terminal)throw Error(JSON.stringify(baseline));
  const mutations={};
  for(const name of ["overlap","cancel_is_completion","double_finalize","skip_finalization"]){
    const r=explore(name);if(!r.error)throw Error(`undetected mutant ${name}`);mutations[name]=r;
  }
  return {baseline,mutations};
}
console.log(JSON.stringify(qualify(), null, 2));
