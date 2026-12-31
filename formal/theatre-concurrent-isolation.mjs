// Bounded strict serializability of a conservative two-key reservation protocol.
// Two fixed transactions; atomic lock acquisition and durable decisions/apply are assumed.
// No implementation, crash-storage, fairness, authentication, or arbitrary-size proof.
function verify() {
  const fail = msg => { throw new Error(msg); };
  // State: committed resource values; each transaction has phase, read mask,
  // and precedence bits (which other transaction responded before invocation).
  // Phases: 0 not invoked, 1 invoked, 2 prepared, 3 durable commit decision,
  // 4 durable application, 5 successful response, 6 aborted, 7 abort response.
  const initial = [3,0,-1,0,0,-1,0];
  const phases = s => [s[1],s[4]];
  const key = s => s.join(',');
  const terminal = p => p === 5 || p === 7;
  const locks = (s,t,mode) => {
    const p=s[1+3*t];
    return (p===2 || (p===3 && mode!=='early_unlock')) ? (mode==='write_only'?1<<t:3) : 0;
  };
  function successors(s,mode) {
    const out=[];
    for(let t=0;t<2;t++){
      const i=1+3*t,other=1+3*(1-t),p=s[i];
      const emit=(op,fn)=>{const n=s.slice();fn(n);out.push([`${t}:${op}`,n]);};
      if(p===0)emit('invoke',n=>{n[i]=1;n[i+2]=terminal(s[other])?1:0;});
      if(p===1){
        const requested=mode==='write_only'?1<<t:3;
        if(!(requested&locks(s,1-t,mode)))emit('prepare',n=>{n[i]=2;n[i+1]=s[0];});
        emit('abort',n=>{n[i]=6;});
      }
      if(p===2){
        emit('decide_commit',n=>{n[i]=3;});
        emit('abort',n=>{n[i]=6;});
      }
      if(p===3)emit('apply',n=>{n[i]=4;if(s[i+1]===3)n[0]&=~(1<<t);});
      if(p===4)emit('respond',n=>{n[i]=5;});
      if(p===6)emit('respond_abort',n=>{n[i]=7;});
    }
    return out;
  }
  // Independent sequential specification: a successful transaction reads
  // both on-call bits, and turns its own bit off only if both are on.
  // Aborted transactions have no effects and no successful read response.
  function serializable(s,ignoreTime=false){
    const orders=[[0,1],[1,0]];
    return orders.some(order=>{
      if(!ignoreTime && order.some((t,pos)=>pos===0&&s[3+3*t]===1))return false;
      let value=3;
      for(const t of order){
        const i=1+3*t;
        if(s[i]===7)continue;
        if(s[i]!==5||s[i+1]!==value)return false;
        if(value===3)value&=~(1<<t);
      }
      return value===s[0];
    });
  }
  function explore(mode){
    const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);
    let edges=0,complete=0,bothCommitted=0,violations=0,witness=null;
    for(let k=0;k<queue.length;k++){
      const {s,trace}=queue[k];
      if(phases(s).every(terminal)){
        complete++;
        if(phases(s).every(p=>p===5))bothCommitted++;
        if(!serializable(s)||s[0]===0){violations++;if(!witness)witness={trace,state:s};}
      }
      for(const [op,n] of successors(s,mode)){
        edges++;
        if(!seen.has(key(n))){seen.add(key(n));queue.push({s:n,trace:[...trace,op]});}
      }
    }
    return {states:seen.size,edges,complete,bothCommitted,violations,witness};
  }
  const correct=explore('correct'),writeOnly=explore('write_only'),earlyUnlock=explore('early_unlock');
  if(!correct.complete||!correct.bothCommitted||correct.violations)fail('baseline failed');
  if(!writeOnly.violations||!earlyUnlock.violations)fail('mutation escaped');
  // Valid sequential order T1 then T0 is prohibited because T0 responded
  // before T1 invocation. Without real-time checking it would be accepted.
  const reversed=[1,5,1,0,5,3,1];
  if(!serializable(reversed,true)||serializable(reversed))fail('real-time oracle control failed');
  return {correct,writeOnly,earlyUnlock,realTimeControl:'rejected'};
}
console.log(JSON.stringify(verify(), null, 2));
