// Candidate ordered restart transaction; no production runtime/liveness proof.
function explore(strategy,fault=""){
  // One recovery transaction, ordered 3-child roster, fresh generation on
  // startup; bounded failure and rollback. Acknowledged stop/start is abstract.
  const initial={mode:"idle",failed:-1,affected:[],children:[0,1,2].map(()=>({phase:"live",gen:1})),started:[],stopped:[]};
  const key=x=>JSON.stringify(x),clone=x=>JSON.parse(key(x));
  const ops=[];
  for(let i=0;i<3;i++)for(const kind of ["panic","stop_ack","start_ok","start_fail","stale_ack","rollback_ack"])ops.push({kind,i});
  ops.push({kind:"shutdown",i:0});
  const scope=i=>strategy==="one_for_all"?[0,1,2]:strategy==="rest_for_one"?[0,1,2].filter(j=>j>=i):[i];
  const highest=(s,phase)=>s.affected.slice().reverse().find(i=>s.children[i].phase===phase);
  const lowest=(s,phase)=>s.affected.find(i=>s.children[i].phase===phase);
  function step(s,o){
    const n=clone(s), c=n.children[o.i];
    if(o.kind==="shutdown"){
      n.mode="terminal";for(const child of n.children)child.phase="retired";return n;
    }
    if(s.mode==="idle"&&o.kind==="panic"){
      n.failed=o.i;n.affected=scope(o.i);
      if(fault==="wrong_scope")n.affected=[0,1,2];
      n.mode="stopping";
      for(const i of n.affected)n.children[i].phase="stopping";
      return n;
    }
    if(s.mode==="stopping"&&(o.kind==="stop_ack"||fault==="stale_ack"&&o.kind==="stale_ack")){
      if(c.phase==="stopping"&&(fault==="stop_order"||o.i===highest(s,"stopping"))){
        c.phase="stopped";n.stopped.push(o.i);
        if(n.affected.every(i=>n.children[i].phase==="stopped")||fault==="early_start")n.mode="starting";
      }
    }else if(s.mode==="starting"&&["start_ok","start_fail"].includes(o.kind)){
      if(c.phase==="stopped"&&(fault==="start_order"||o.i===lowest(s,"stopped"))){
        if(o.kind==="start_fail"){
          n.mode="rollback";c.phase="retired";
          for(const i of n.affected)if(n.children[i].phase==="stopped")n.children[i].phase="retired";
          for(const i of n.started)n.children[i].phase="rollback";
          if(!n.started.length)n.mode="escalated";
          if(fault==="skip_rollback")n.mode="escalated";
        }else{
          c.phase="staged";if(fault!=="reuse_generation")c.gen++;n.started.push(o.i);
          if(n.affected.every(i=>n.children[i].phase==="staged")){
            for(const i of n.affected)n.children[i].phase="live";n.mode="complete";
          }
        }
      }
    }else if(s.mode==="rollback"&&o.kind==="rollback_ack"&&c.phase==="rollback"&&o.i===highest(s,"rollback")){
      c.phase="retired";if(n.affected.every(i=>n.children[i].phase==="retired"))n.mode="escalated";
    }
    return n;
  }
  function verify(s,o,n){
    const assert=(ok,msg)=>{if(!ok)throw Error(msg+" "+JSON.stringify({s,o,n}));};
    if(n.failed>=0){
      assert(key(n.affected)===key(scope(n.failed)),"wrong restart scope");
      assert(key(n.stopped)===key([...n.affected].reverse().slice(0,n.stopped.length)),"wrong stop order");
      assert(key(n.started)===key(n.affected.slice(0,n.started.length)),"wrong start order");
      if(["starting","rollback","complete","escalated"].includes(n.mode))assert(n.stopped.length===n.affected.length,"startup before full stop");
      for(let i=0;i<3;i++){
        const c=n.children[i];
        assert(c.gen===(n.started.includes(i)?2:1),"generation reuse");
        if(!n.affected.includes(i)&&n.mode!=="terminal")assert(c.phase==="live"&&c.gen===1,"unaffected sibling changed");
        if(n.affected.includes(i)&&["stopping","starting","rollback","escalated"].includes(n.mode))assert(c.phase!=="live","partial startup became visible");
      }
    }
    if(n.mode==="escalated")assert(n.affected.every(i=>n.children[i].phase==="retired"),"escalation retained partially started children");
    if(n.mode==="complete")assert(n.affected.every(i=>n.children[i].phase==="live"&&n.children[i].gen===2),"incomplete restart");
    if(o.kind==="stale_ack")assert(key(s)===key(n),"stale stop receipt changed state");
    if(s.mode==="terminal"||n.mode==="terminal")assert(n.mode==="terminal"&&n.children.every(c=>c.phase==="retired"),"shutdown revival");
  }
  const todo=[initial],seen=new Set([key(initial)]),w=new Set();let edges=0;
  for(let j=0;j<todo.length;j++)for(const o of ops){
    const s=todo[j],n=step(s,o);verify(s,o,n);edges++;
    if(n.mode==="complete")w.add("complete");
    if(n.mode==="escalated"&&n.started.length===0)w.add("first_start_failure");
    if(n.mode==="escalated"&&n.started.length>0)w.add("partial_start_rollback");
    if(s.mode==="stopping"&&o.kind==="stale_ack")w.add("stale_receipt");
    if(s.mode==="starting"&&o.kind==="shutdown")w.add("shutdown_during_start");
    const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
  }
  for(const name of ["complete","first_start_failure","stale_receipt","shutdown_during_start",...(strategy==="one_for_one"?[]:["partial_start_rollback"])])if(!w.has(name))throw Error("missing coverage "+name);
  return {states:todo.length,transitions:edges,witnesses:[...w].sort()};
}
function run(){
 const strategies={};for(const s of ["one_for_one","one_for_all","rest_for_one"])strategies[s]=explore(s);
 const mutants={};for(const [strategy,fault] of [["rest_for_one","wrong_scope"],["one_for_all","stop_order"],["one_for_all","start_order"],["one_for_all","early_start"],["one_for_all","stale_ack"],["one_for_all","reuse_generation"],["one_for_all","skip_rollback"]]){
  let caught=false;try{explore(strategy,fault)}catch(e){if(e.message.startsWith("missing coverage"))throw e;caught=true;mutants[fault]=e.message.split(" {")[0];}if(!caught)throw Error("undetected "+fault);
 }
 return {strategies,mutants,evidence:"BOUNDED_CANDIDATE_RECOVERY_TRANSACTION_ONLY"};
}
console.log(JSON.stringify(run(),null,2));
