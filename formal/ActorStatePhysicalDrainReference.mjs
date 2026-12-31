// HOST_ONLY: bounded abstract drain model; no implementation refinement claim.
function verifyDrain(){
  const start={generation:1,phase:"live",turns:[0,0],readers:0,writer:-1};
  // turn 0 idle, 1 running, 2 suspended, 3 cancelling; leases per turn implicit in readers bitmask/writer.
  const actions=[];
  for(let i=0;i<2;i++)for(let g=1;g<=2;g++)for(const op of ["enter","read","write","release","suspend","resume","cancel","unwind","finish"])actions.push([op,i,g]);
  actions.push(["stop",0,0],["restart",0,0]);
  const key=s=>JSON.stringify(s);
  function step(s,[op,i,g],mutant){
    const n=JSON.parse(key(s)),live=g===s.generation||mutant==="stale-generation",t=s.turns[i],has=(s.readers&(1<<i))!==0||s.writer===i;
    let accepted=false;
    if(op==="stop"&&s.phase==="live"){n.phase="draining";accepted=true;for(let j=0;j<2;j++)if(n.turns[j])n.turns[j]=3;}
    if(op==="restart"&&s.phase==="draining"&&s.generation<2&&(s.turns.every(x=>x===0)&&s.readers===0&&s.writer===-1||mutant==="early-restart")){
      n.phase="live";n.generation++;accepted=true;
    }
    if(!live)return [n,accepted];
    if(op==="enter"&&s.phase==="live"&&t===0){n.turns[i]=1;accepted=true;}
    if(op==="read"&&s.phase==="live"&&t===1&&!has&&(s.writer===-1||mutant==="reader-with-writer")){n.readers|=1<<i;accepted=true;}
    if(op==="write"&&s.phase==="live"&&t===1&&!has&&s.writer===-1&&(s.readers===0||mutant==="writer-with-reader")){n.writer=i;accepted=true;}
    if(op==="release"&&has&&(t===1||t===3)){n.readers&=~(1<<i);if(s.writer===i)n.writer=-1;accepted=true;}
    if(op==="suspend"&&s.phase==="live"&&t===1&&(!has||mutant==="suspend-with-loan")){n.turns[i]=2;accepted=true;}
    if(op==="resume"&&s.phase==="live"&&t===2){n.turns[i]=1;accepted=true;}
    if(op==="cancel"&&(t===1||t===2)){n.turns[i]=3;accepted=true;if(mutant==="cancel-releases-early"){n.readers&=~(1<<i);if(s.writer===i)n.writer=-1;}}
    if(op==="unwind"&&t===3){n.readers&=~(1<<i);if(s.writer===i)n.writer=-1;n.turns[i]=0;accepted=true;}
    if(op==="finish"&&t===1&&(!has||mutant==="finish-with-loan")){n.turns[i]=0;accepted=true;}
    return [n,accepted];
  }
  function invariant(s,a,n,ok){
    const [op,i,g]=a;
    if(n.writer!==-1&&n.readers!==0)return "reader/writer exclusion";
    for(let j=0;j<2;j++)if((n.readers&(1<<j))||n.writer===j)if(![1,3].includes(n.turns[j]))return "lease must have physical owner";
    if(n.phase==="draining"&&n.turns.some(t=>t!==0&&t!==3))return "drain closes logical execution";
    if(n.generation!==s.generation&&(op!=="restart"||s.turns.some(Boolean)||s.readers||s.writer!==-1))return "restart before physical quiescence";
    if(g!==0&&g!==s.generation&&ok)return "stale generation accepted";
    if(!ok&&key(n)!==key(s))return "rejected operation mutates";
    if(op==="cancel"||op==="stop")if(s.readers!==n.readers||s.writer!==n.writer)return "logical cancellation reclaimed physical loan";
    if(ok&&g!==0&&(s.readers&(1<<(1-i)))!==(n.readers&(1<<(1-i))))return "peer read loan corrupted";
    if(ok&&g!==0&&s.writer===1-i&&n.writer!==s.writer)return "peer write loan corrupted";
    return null;
  }
  function explore(mutant){
    const seen=new Set([key(start)]),q=[{s:start,trace:[]}];let edges=0;
    for(let j=0;j<q.length;j++)for(const a of actions){
      const {s,trace}=q[j],[n,ok]=step(s,a,mutant);edges++;
      const reason=invariant(s,a,n,ok);
      if(reason)return {reason,trace:[...trace,a]};
      if(!seen.has(key(n))){seen.add(key(n));q.push({s:n,trace:[...trace,a]});}
    }
    return {states:seen.size,edges};
  }
  const baseline=explore("");if(baseline.reason)throw Error(JSON.stringify(baseline));
  const mutations={};
  for(const m of ["stale-generation","early-restart","reader-with-writer","writer-with-reader","suspend-with-loan","cancel-releases-early","finish-with-loan"]){const res=explore(m);if(!res.reason)throw Error("survived "+m);mutations[m]=res;}
  const path=[["enter",0,1],["read",0,1],["stop",0,0],["unwind",0,1],["restart",0,0],["enter",0,2],["write",0,2]];
  let s=start;for(const a of path){const [n,ok]=step(s,a,"");if(!ok)throw Error("positive drain rejected");s=n;}
  if(s.generation!==2||s.writer!==0)throw Error("restart witness missing");
  return {baseline,mutations,positive:true};
}
console.log('ACTOR_STATE_DRAIN_MODEL_PASS HOST_ONLY',JSON.stringify(verifyDrain()));

// Distinct physical turn epochs fence callbacks within one incarnation.
function verifyTurnEpoch(){
  const init={actor:1,phase:0,epoch:[0,0],state:[0,0],loan:[0,0]};
  const actions=[["stop",0,0,0],["restart",0,0,0]];
  for(let i=0;i<2;i++)for(let g=1;g<=2;g++)for(let e=1;e<=2;e++)for(const op of ["enter","read","write","release","suspend","resume","cancel","unwind","finish"])actions.push([op,i,g,e]);
  const key=s=>JSON.stringify(s);
  function step(s,[op,i,g,e],m){
    const n=JSON.parse(key(s)),st=s.state[i],l=s.loan[i];let ok=false;
    if(op==="stop"&&s.phase===0){n.phase=1;n.state=n.state.map(x=>x?3:0);return [n,true];}
    if(op==="restart"&&s.phase===1&&s.actor<2&&(s.state.every(x=>!x)&&s.loan.every(x=>!x)||m==="early-restart")){n.actor++;n.phase=0;n.epoch=[0,0];return [n,true];}
    if(g!==s.actor&&m!=="ignore-generation")return [n,false];
    if(op==="enter"){if(s.phase===0&&st===0&&e===s.epoch[i]+1&&e<=2){n.epoch[i]=e;n.state[i]=1;ok=true;}return [n,ok];}
    if(e!==s.epoch[i]&&m!=="ignore-turn-epoch")return [n,false];
    if(op==="read"&&s.phase===0&&st===1&&!l&&(s.loan[1-i]!==2||m==="read-with-writer")){n.loan[i]=1;ok=true;}
    if(op==="write"&&s.phase===0&&st===1&&!l&&(!s.loan[1-i]||m==="write-with-reader")){n.loan[i]=2;ok=true;}
    if(op==="release"&&l&&(st===1||st===3)){n.loan[i]=0;ok=true;}
    if(op==="suspend"&&s.phase===0&&st===1&&(!l||m==="suspend-with-loan")){n.state[i]=2;ok=true;}
    if(op==="resume"&&s.phase===0&&st===2){n.state[i]=1;ok=true;}
    if(op==="cancel"&&(st===1||st===2)){n.state[i]=3;ok=true;if(m==="cancel-releases-early")n.loan[i]=0;}
    if(op==="unwind"&&st===3){n.loan[i]=0;n.state[i]=0;ok=true;}
    if(op==="finish"&&st===1&&(!l||m==="finish-with-loan")){n.state[i]=0;ok=true;}
    return [n,ok];
  }
  function check(s,[op,i,g,e],n,ok){
    if(n.loan.includes(2)&&n.loan.filter(Boolean).length!==1)return "exclusive writer";
    if(n.loan.some((l,j)=>l&&![1,3].includes(n.state[j])))return "physical loan owner";
    if(n.phase===1&&n.state.some(x=>x===1||x===2))return "drain closes active execution";
    if(n.actor!==s.actor&&(op!=="restart"||s.state.some(Boolean)||s.loan.some(Boolean)))return "restart before physical retirement";
    if(ok&&g!==0&&g!==s.actor)return "stale actor generation";
    if(ok&&g!==0&&op!=="enter"&&e!==s.epoch[i])return "stale turn epoch";
    if(ok&&op==="enter"&&(e!==s.epoch[i]+1||n.epoch[i]!==e))return "turn epoch reuse";
    if(!ok&&key(n)!==key(s))return "rejection mutation";
    if((op==="stop"||op==="cancel")&&key(s.loan)!==key(n.loan))return "logical cancellation frees physical loan";
    if(ok&&g!==0&&(s.loan[1-i]!==n.loan[1-i]||s.state[1-i]!==n.state[1-i]||s.epoch[1-i]!==n.epoch[1-i]))return "peer slot corruption";
    return null;
  }
  function explore(m){
    const seen=new Set([key(init)]),queue=[{s:init,path:[]}];let edges=0;
    for(let j=0;j<queue.length;j++)for(const a of actions){const {s,path}=queue[j],[n,ok]=step(s,a,m);edges++;const reason=check(s,a,n,ok);if(reason)return {reason,path:[...path,a]};if(!seen.has(key(n))){seen.add(key(n));queue.push({s:n,path:[...path,a]});}}
    return {states:seen.size,edges};
  }
  const baseline=explore("");if(baseline.reason)throw Error(JSON.stringify(baseline));
  const mutants={};for(const m of ["ignore-generation","ignore-turn-epoch","early-restart","read-with-writer","write-with-reader","suspend-with-loan","cancel-releases-early","finish-with-loan"]){const v=explore(m);if(!v.reason)throw Error("survived "+m);mutants[m]=v;}
  let s=init;for(const a of [["enter",0,1,1],["read",0,1,1],["cancel",0,1,1],["unwind",0,1,1],["enter",0,1,2],["write",0,1,2]]){const [n,ok]=step(s,a,"");if(!ok)throw Error("positive path");s=n;}
  for(const a of [["release",0,1,1],["cancel",0,1,1],["finish",0,1,1]])if(step(s,a,"")[1])throw Error("stale turn accepted");
  for(const a of [["stop",0,0,0],["unwind",0,1,2],["restart",0,0,0],["enter",0,2,1]]){const [n,ok]=step(s,a,"");if(!ok)throw Error("positive restart");s=n;}
  if(step(s,["finish",0,1,1],"")[1])throw Error("stale generation accepted");
  return {baseline,mutants,positive:true};
}
console.log('ACTOR_STATE_TURN_EPOCH_PASS HOST_ONLY',JSON.stringify(verifyTurnEpoch()));
