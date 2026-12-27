// HOST_ONLY: finite exhaustive trace refinement; no compiler or guest parity claim.
function verify(){
  // Finite reference exploration: all histories over a small payload alphabet,
  // capacities 1..4. Sequential linearization points only, no guest execution.
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const events=[{op:"close"},{op:"read"},...[-1,0,1].map(value=>({op:"write",value}))];
  function abstract(s,e,capacity){
    if(e.op==="close")return {status:"closed",s:{q:s.q,closed:true}};
    if(e.op==="write"){
      if(s.closed)return {status:"closed",s};
      if(s.q.length===capacity)return {status:"full",s};
      return {status:"ok",s:{q:[...s.q,e.value],closed:false}};
    }
    if(s.q.length)return {status:"some",value:s.q[0],s:{q:s.q.slice(1),closed:s.closed}};
    return {status:s.closed?"eof":"empty",s};
  }
  function concrete(s,e,c,fault){
    const n={...s,cells:[...s.cells]};
    const ret=(status,value)=>({status,...(value===undefined?{}:{value}),s:n});
    if(e.op==="close"){n.closed=fault==="toggle_close"?!s.closed:true;return ret("closed");}
    if(e.op==="write"){
      if(s.closed){
        if(fault==="closed_mutation")n.cells[s.tail]=e.value;
        if(fault!=="full_before_closed"||s.count!==c)return ret("closed");
      }
      if(s.count===c){
        if(fault==="full_mutation")n.cells[s.tail]=e.value;
        return ret("full");
      }
      n.cells[s.tail]=e.value;n.tail=fault==="no_wrap"?s.tail+1:(s.tail+1)%c;n.count++;
      return ret("ok");
    }
    if(s.closed&&fault==="premature_eof")return ret("eof");
    if(!s.count)return ret(s.closed?"eof":fault==="empty_as_eof"?"eof":"empty");
    const v=n.cells[fault==="lifo"?(s.tail+c-1)%c:s.head];
    n.head=(s.head+1)%c;n.count--;return ret("some",v);
  }
  function project(s,c){
    if(s.cells.length!==c||s.head<0||s.head>=c||s.tail<0||s.tail>=c||
       s.count<0||s.count>c||s.tail!==(s.head+s.count)%c)return null;
    return {closed:s.closed,q:Array.from({length:s.count},(_,i)=>s.cells[(s.head+i)%c])};
  }
  function explore(c,fault=""){
    const initial={head:0,tail:0,count:0,closed:false,cells:Array(c).fill(0)};
    const states=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
    let transitions=0;const outcomes=new Set();
    for(let i=0;i<states.length;i++)for(const e of events){
      const {s,trace}=states[i],a=abstract(project(s,c),e,c),r=concrete(s,e,c,fault);
      transitions++;outcomes.add(`${e.op}:${r.status}`);
      const invalidMutation=(e.op==="write"&&r.status!=="ok"||e.op==="read"&&r.status!=="some")&&!eq(s,r.s);
      const p=project(r.s,c);
      if(invalidMutation||r.status!==a.status||r.value!==a.value||!p||p.closed!==a.s.closed||!eq(p.q,a.s.q))
        return {violation:true,trace:[...trace,e],transitions};
      const key=JSON.stringify(r.s);
      if(!seen.has(key)){seen.add(key);states.push({s:r.s,trace:[...trace,e]});}
    }
    return {violation:false,states:states.length,transitions,outcomes:[...outcomes].sort()};
  }
  const normal=[1,2,3,4].map(capacity=>({capacity,...explore(capacity)}));
  const required=["close:closed","read:empty","read:eof","read:some","write:closed","write:full","write:ok"];
  if(normal.some(r=>r.violation||!eq(r.outcomes,required)))throw Error("reference refinement failed or outcome missing");
  const faults=["toggle_close","closed_mutation","full_before_closed","full_mutation","no_wrap","premature_eof","empty_as_eof","lifo"];
  const mutants=faults.map(fault=>({fault,...explore(2,fault)}));
  if(mutants.some(m=>!m.violation))throw Error("negative control missed");
  return {normal,mutants,scope:"HOST_ONLY finite sequential ring vs abstract FIFO; not a scheduler, emitted-code or guest proof"};
}
console.log(JSON.stringify(verify(),null,2));
