// Bounded batch-write FIFO refinement oracle.
function batchRefinement(){
  const batches=[[],["-9223372036854775808"],["0","9223372036854775807"],["7","-1","8"]];
  const alphabet=[...batches.map(values=>({op:"write",values})),{op:"read"},{op:"close"}];
  const key=JSON.stringify;
  function explore(cap,fault=""){
    const init={cells:Array(cap).fill("0"),head:0,tail:0,count:0,closed:false};
    const project=s=>({q:Array.from({length:s.count},(_,i)=>s.cells[(s.head+i)%cap]),closed:s.closed});
    function valid(s){return s.count>=0&&s.count<=cap&&s.head>=0&&s.head<cap&&s.tail>=0&&s.tail<cap&&s.tail===(s.head+s.count)%cap;}
    function model(s,e){const n={q:[...s.q],closed:s.closed};let result;
      if(e.op==="close"){result=s.closed?"already":"closed";n.closed=true;}
      else if(e.op==="read"){result=n.q.length?["some",n.q.shift()]:n.closed?"eof":"empty";}
      else if(s.closed)result="closed";
      else if(e.values.length>cap-n.q.length)result="full";
      else{n.q.push(...e.values);result="written";}
      return {n,result};}
    function concrete(s,e){const n={...s,cells:[...s.cells]};let result;
      if(e.op==="close"){result=s.closed?"already":"closed";n.closed=true;}
      else if(e.op==="read"){if(n.count){result=["some",n.cells[n.head]];n.head=(n.head+1)%cap;n.count--;}else result=n.closed?"eof":"empty";}
      else if(fault==="full_before_closed"&&e.values.length>cap-n.count)result="full";
      else if(n.closed)result="closed";
      else if(e.values.length>cap-n.count){result="full";if(fault==="partial_reject"&&n.count<cap&&e.values.length)n.cells[n.tail]=e.values[0];}
      else{const values=fault==="reverse"?[...e.values].reverse():e.values;for(const v of values){n.cells[n.tail]=v;n.tail=(n.tail+(fault==="no_wrap_step"?0:1))%cap;}n.count+=fault==="bad_count"?1:values.length;result="written";}
      return {n,result};}
    const todo=[init],seen=new Set([key(init)]);let edges=0;
    for(let i=0;i<todo.length;i++){
      const s=todo[i];if(!valid(s))throw Error("invalid state");
      for(const e of alphabet){edges++;const a=model(project(s),e),b=concrete(s,e);
        const rejected=e.op==="write"&&(a.result==="full"||a.result==="closed");
        if(!valid(b.n)||key(a.result)!==key(b.result)||key(a.n)!==key(project(b.n))||(rejected&&key(s)!==key(b.n)))return {violation:true,edges,state:s,event:e};
        const k=key(b.n);if(!seen.has(k)){seen.add(k);todo.push(b.n);}
      }
    }
    return {violation:false,states:todo.length,edges};
  }
  const normal=[1,2,3,4].map(cap=>({cap,...explore(cap)})),mutants=["full_before_closed","partial_reject","reverse","no_wrap_step","bad_count"].map(fault=>({fault,...explore(3,fault)}));
  if(normal.some(x=>x.violation)||mutants.some(x=>!x.violation))throw Error("batch model failure");
  return {normal,mutants,scope:"HOST_ONLY; capacities 1..4, finite batch alphabet, atomic transitions; not a production concurrency or arbitrary payload proof"};
}
console.log(JSON.stringify(batchRefinement(),null,2));
