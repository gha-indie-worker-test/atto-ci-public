// MODEL_ONLY: two fixed logical sites, one session identity per site per epoch.
// Two non-reused epochs; restart retires at exhaustion. No transport or scheduler proof.
function verify() {
  const ops=["open","prepare","admit","commit","reply","wrong","cancel","complete","abort"];
  const phases=["empty","owned","prepared","admitted","committed","terminal","removed"];
  const bits=[0,1,2,6,14,16,32];
  const table={
    empty:{open:["owned","yes"]}, owned:{prepare:["prepared","yes"],abort:["removed","yes"]},
    prepared:{admit:["admitted","yes"],cancel:["removed","NOT_ADMITTED"]},
    admitted:{commit:["committed","yes"],cancel:["removed","OUTCOME_UNKNOWN"]},
    committed:{reply:["terminal","yes"],cancel:["removed","COMMITTED"]},
    terminal:{complete:["removed","yes"],abort:["removed","yes"]}, removed:{}
  };
  const denied=op=>op==="cancel"?"REJECTED":"no";
  const key=s=>s.join(",");
  function oracle(s,[op,i,g]){
    if(op==="restart")return s[0]===3?[s,"no"]:s[0]===2?[[3,"empty","empty"],"no"]:[[2,"empty","empty"],"yes"];
    if(s[0]===3||s[0]!==g)return [s,denied(op)];
    const t=table[s[i+1]][op];
    if(!t)return [s,denied(op)];
    const n=s.slice();n[i+1]=t[0];return [n,t[1]];
  }
  function encode(s){return [s[0],bits[phases.indexOf(s[1])],bits[phases.indexOf(s[2])]];}
  function candidate(s,[op,i,g],mutant){
    const n=s.slice();
    if(op==="restart"){
      if(s[0]===3)return [s,"no"];
      n[0]=s[0]+1;
      if(mutant!=="retain_old")n[1]=n[2]=0;
      if(mutant==="wrap_epoch"&&n[0]===3)n[0]=1;
      return [n,n[0]===3?"no":"yes"];
    }
    if(s[0]===3||(s[0]!==g&&!(mutant==="omit_epoch"&&g<s[0]&&op!=="open")))return [s,denied(op)];
    const k=i+1,v=s[k];let out=denied(op);
    if(op==="open"&&(v===0||(mutant==="reuse_identity"&&v===32))){n[k]=1;out="yes";}
    if(op==="prepare"&&v===1){n[k]=2;out="yes";}
    if(op==="admit"&&v===2){n[k]=6;out="yes";}
    if(op==="commit"&&v===6){n[k]=14;out="yes";}
    if(op==="reply"&&v===14){n[k]=16;out="yes";}
    if(op==="cancel"&&(v&2)){n[k]=32;out=v&8?"COMMITTED":v&4?"OUTCOME_UNKNOWN":"NOT_ADMITTED";}
    if(op==="complete"&&v===16){n[k]=32;out="yes";}
    if(op==="abort"&&(v===1||v===16)){n[k]=32;out="yes";}
    if(mutant==="peer_cancel"&&op==="cancel"&&out!=="REJECTED")n[2-i]=32;
    return [n,out];
  }
  const commands=[["restart",0,0]];
  for(const op of ops)for(let i=0;i<2;i++)for(let g=1;g<=2;g++)commands.push([op,i,g]);
  function explore(mutant=""){
    const initial=[1,"empty","empty"], q=[{s:initial,trace:[]}], seen=new Set([key(initial)]);
    let edges=0, stale=0;
    for(let at=0;at<q.length;at++){
      const {s,trace}=q[at];
      for(const cmd of commands){
        const [expected,out]=oracle(s,cmd);
        const [actual,result]=candidate(encode(s),cmd,mutant);edges++;
        if(cmd[0]!=="restart"&&cmd[2]!==s[0])stale++;
        if(result!==out||key(actual)!==key(encode(expected)))return {edges,witness:[...trace,cmd],expected,out,actual,result};
        if(!seen.has(key(expected))){seen.add(key(expected));q.push({s:expected,trace:[...trace,cmd]});}
      }
    }
    return {states:seen.size,edges,stale,witness:null};
  }
  const baseline=explore();
  if(baseline.states!==99||baseline.edges!==3663||baseline.stale!==1800||baseline.witness)throw Error("unexpected census "+JSON.stringify(baseline));
  const mutants={};
  for(const m of ["retain_old","wrap_epoch","omit_epoch","reuse_identity","peer_cancel"]){
    mutants[m]=explore(m);if(!mutants[m].witness)throw Error("survived "+m);
  }
  return {scope:"MODEL_ONLY",baseline,mutants};
}
console.log(JSON.stringify(verify()));
