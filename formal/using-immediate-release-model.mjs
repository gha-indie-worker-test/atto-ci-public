// Bounded reference transition-system check, not compiler refinement.
function verify(){
  const initial={next:0,stack:[],live:0,closed:0,phase:"run",target:0,terminal:false};
  const bit=i=>1<<i;
  const fail=(s,why)=>{throw Error(why+" "+JSON.stringify(s))};
  function check(s){
    let mask=0;
    for(const i of s.stack){if(mask&bit(i))fail(s,"duplicate stack");mask|=bit(i)}
    if(mask!==s.live || (s.live&s.closed) || (s.live|s.closed)!==((1<<s.next)-1))fail(s,"ownership conservation");
    if(s.phase==="done"&&(s.live||s.stack.length))fail(s,"premature terminal publication");
    if(s.phase==="exit"&&(s.target<0||s.target>s.stack.length))fail(s,"invalid exit target");
  }
  function transitions(s,mutant){
    const out=[];const add=(op,t)=>out.push([op,t]);
    if(s.phase==="run"){
      if(s.next<4&&s.stack.length<3)add("acquire",{...s,next:s.next+1,stack:[...s.stack,s.next],live:s.live|bit(s.next)});
      add("failed-acquire",{...s});
      if(s.stack.length){
        add("suspend",mutant==="suspend-release"?{...s,phase:"suspended",live:0}:{...s,phase:"suspended"});
        for(let d=0;d<s.stack.length;d++)add("exit:"+d,{...s,phase:"exit",target:d,terminal:false});
      }
      add("cancel",{...s,phase:"exit",target:0,terminal:true});
    } else if(s.phase==="suspended"){
      add("resume",{...s,phase:"run"});add("cancel",{...s,phase:"exit",target:0,terminal:true});
    } else if(s.phase==="exit"){
      add("cancel",{...s,target:0,terminal:true});
      if(s.stack.length>s.target){
        const i=mutant==="fifo"?s.stack[0]:s.stack[s.stack.length-1];
        add("release:"+i,{...s,stack:mutant==="fifo"?s.stack.slice(1):s.stack.slice(0,-1),live:s.live&~bit(i),closed:s.closed|bit(i)});
        if(mutant==="early-publish")add("publish",{...s,phase:s.terminal?"done":"run"});
      }else{
        add("publish",{...s,phase:s.terminal?"done":"run"});
        if(mutant==="double-close"&&s.closed)add("release-again",{...s});
      }
    }
    return out;
  }
  function edge(s,op,t){
    if(op.startsWith("release:")){
      const i=Number(op.split(":")[1]);
      if(s.phase!=="exit"||s.stack.length<=s.target||i!==s.stack[s.stack.length-1]||!(s.live&bit(i))||(s.closed&bit(i)))fail(s,"not exactly-once LIFO");
      if(t.live!==(s.live&~bit(i))||t.closed!==(s.closed|bit(i)))fail(t,"not physically retired in model");
    }
    if(op==="release-again")fail(s,"double release");
    if(op==="publish"&&(s.phase!=="exit"||s.stack.length!==s.target||t.live!==s.live))fail(s,"publication before release");
    if(["suspend","resume","failed-acquire","cancel"].includes(op)&&(t.live!==s.live||t.closed!==s.closed||t.next!==s.next))fail(t,"non-release transition changed ownership");
    if(op==="acquire"&&(t.live!==(s.live|bit(s.next))||t.closed!==s.closed))fail(t,"bad acquire");
  }
  function explore(mutant){
    const key=s=>JSON.stringify([s.next,s.stack,s.live,s.closed,s.phase,s.target,s.terminal]);
    const seen=new Set([key(initial)]),queue=[initial];let edges=0;
    for(let p=0;p<queue.length;p++){
      const s=queue[p];check(s);
      for(const [op,t] of transitions(s,mutant)){edges++;edge(s,op,t);check(t);const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t)}}
    }
    if(mutant==="none"&&!queue.some(s=>s.phase==="run"&&s.next===4&&s.closed===15&&s.live===0))throw Error("missing sequential reacquisition witness");
    return {states:seen.size,edges};
  }
  const result=explore("none");const controls={};
  for(const m of ["fifo","early-publish","double-close","suspend-release"]){let failure;try{explore(m)}catch(e){failure=String(e.message)}if(!failure)throw Error("surviving mutant "+m);controls[m]=failure.split(" {")[0]}
  // The finite graph is a single-task abstract model. Release steps stand for completed
  // resource settlement, not a proof of any actual destructor or scheduler implementation.
  return {...result,controls};
}
console.log(JSON.stringify(verify()));
