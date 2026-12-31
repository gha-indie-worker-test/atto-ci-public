// Bounded abstract model; no implementation or weak-memory refinement.
function verify() {
  // Abstract, one terminal edge per session; two independent session identities.
  // Candidate encodes affine owner and pending/committed/terminal authority as bits.
  // Independent oracle uses a phase transition table. No runtime refinement claim.
  const ops=["prepare","admit","commit","reply","wrong_reply","cancel","complete"];
  const phases=["owner","prepared","admitted","committed","terminal","removed"];
  const masks=[1,2,6,14,16,0];
  const table={
    owner:{prepare:["prepared","yes"]},
    prepared:{admit:["admitted","yes"],cancel:["removed","NOT_ADMITTED"]},
    admitted:{commit:["committed","yes"],cancel:["removed","OUTCOME_UNKNOWN"]},
    committed:{reply:["terminal","yes"],cancel:["removed","COMMITTED"]},
    terminal:{complete:["removed","yes"]},removed:{}
  };
  const denied=op=>op==="cancel"?"REJECTED":"no";
  function oracle(s,op,id){
    const next=s.slice(), t=table[s[id]][op];
    if(t){next[id]=t[0];return [next,t[1]];}
    return [next,denied(op)];
  }
  function candidate(s,op,id,mutant=""){
    const next=s.slice(), i=mutant==="cross_session"&&op==="commit"?1-id:id, v=s[i];
    let out=denied(op);
    if(op==="prepare"&&v===1){next[i]=2;out="yes";}
    if(op==="admit"&&v===2){next[i]=6;out="yes";}
    if(op==="commit"&&(v===6||(mutant==="double_commit"&&v===14))){next[i]=14;out="yes";}
    if((op==="reply"||(mutant==="wrong_reply"&&op==="wrong_reply"))&&(v===14||(mutant==="early_reply"&&v===6))){next[i]=16;out="yes";}
    if(op==="cancel"&&(v&2)){next[i]=0;out=(v&8)&&mutant!=="forget_commit"?"COMMITTED":v&4?"OUTCOME_UNKNOWN":"NOT_ADMITTED";}
    if(op==="complete"&&(v===16||(mutant==="early_complete"&&v===14))){next[i]=0;out="yes";}
    return [next,out];
  }
  const key=s=>s.join(",");
  const same=(a,b)=>key(a)===key(b);
  function explore(mutant=""){
    const initial=["owner","owner"], queue=[{s:initial,path:[]}], seen=new Set([key(initial)]);let edges=0;
    for(let n=0;n<queue.length;n++){
      const {s,path}=queue[n];
      for(let id=0;id<2;id++)for(const op of ops){
        const [expected,answer]=oracle(s,op,id);
        const [actual,result]=candidate(s.map(p=>masks[phases.indexOf(p)]),op,id,mutant);
        edges++;
        if(answer!==result||!same(actual,expected.map(p=>masks[phases.indexOf(p)])))
          return {edges,witness:[...path,[id,op]],expected:answer,actual:result};
        if(!seen.has(key(expected))){seen.add(key(expected));queue.push({s:expected,path:[...path,[id,op]]});}
      }
    }
    return {states:seen.size,edges,witness:null};
  }
  function accepts(events,initial){
    function visit(state,used){
      if(used===7)return true;
      for(let i=0;i<3;i++){
        if(used&(1<<i))continue;
        if(events.some((e,j)=>!(used&(1<<j))&&e.end<events[i].start))continue;
        const {id,op,out}=events[i], [next,answer]=oracle(state,op,id);
        if(out===answer&&visit(next,used|(1<<i)))return true;
      }
      return false;
    }
    return visit(initial,0);
  }
  // Enumerate invocation, atomic transition and response for three calls.
  // Each call has three ordered microsteps; all 9!/(3!)^3=1680 schedules.
  const scenarios=[
    [["owner","owner"],[[0,"prepare"],[0,"prepare"],[1,"prepare"]]],
    [["prepared","owner"],[[0,"admit"],[0,"cancel"],[1,"prepare"]]],
    [["admitted","prepared"],[[0,"commit"],[0,"cancel"],[1,"admit"]]],
    [["committed","admitted"],[[0,"reply"],[0,"cancel"],[1,"commit"]]],
    [["committed","committed"],[[0,"reply"],[0,"wrong_reply"],[1,"reply"]]],
    [["terminal","committed"],[[0,"complete"],[0,"complete"],[1,"cancel"]]]
  ];
  let histories=0;
  for(const [initial,calls] of scenarios){
    function schedules(pc,state,events,tick){
      if(tick===9){if(!accepts(events,initial))throw Error("nonlinearizable abstract history");histories++;return;}
      for(let i=0;i<3;i++){
        if(pc[i]===3)continue;
        const p=pc.slice(), ev=events.map(e=>({...e})), [id,op]=calls[i]; let next=state;
        if(p[i]===0)ev[i].start=tick;
        if(p[i]===1){const [s,result]=candidate(state,op,id);next=s;ev[i].out=result;}
        if(p[i]===2)ev[i].end=tick;
        p[i]++;schedules(p,next,ev,tick+1);
      }
    }
    schedules([0,0,0],initial.map(p=>masks[phases.indexOf(p)]),calls.map(([id,op])=>({id,op})),0);
  }
  const correct=explore();
  if(correct.states!==36||correct.edges!==504||correct.witness||histories!==10080)throw Error("census mismatch");
  const mutants={};
  for(const m of ["cross_session","double_commit","wrong_reply","early_reply","forget_commit","early_complete"]){
    mutants[m]=explore(m);if(!mutants[m].witness)throw Error("surviving mutant: "+m);
  }
  const bad=[{id:0,op:"commit",start:0,end:1,out:"yes"},{id:0,op:"commit",start:2,end:3,out:"yes"},{id:1,op:"prepare",start:4,end:5,out:"yes"}];
  if(accepts(bad,["admitted","owner"]))throw Error("history checker accepted double commit");
  return {correct,histories,mutants,impossible_history_controls:1,scope:"MODEL_ONLY"};
}
console.log(JSON.stringify(verify()));
