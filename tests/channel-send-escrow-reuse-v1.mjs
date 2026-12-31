// Reference model for generation-safe send escrow retirement.
function settlementReuseModel() {
  // One reusable operation slot, three distinct epochs, two once-issued
  // callback IDs per epoch, one buffered owner independent of slot lifetime.
  // Atomic sequential steps: not a C++ memory-model or production ABI proof.
  const MAX=3, key=JSON.stringify, blank=()=>Array(MAX).fill("none");
  const actions=[{op:"allocate"},{op:"close"},{op:"read"}];
  for(let g=1;g<=MAX;g++){
    for(const op of ["register","cancel","recover","destroy_start","destroy_done","retire"])actions.push({op,g});
    for(let b=0;b<2;b++)for(const op of ["begin","finish"])actions.push({op,g,b});
  }
  const initialA={g:0,phase:"vacant",callbacks:[0,0],closed:false,q:0,ledger:blank()};
  const initialC={g:0,word:0,issued:0,active:0,closed:false,buffer:0,receipts:[0,0,0]};
  const phases=["vacant","prepared","pending","rejected","destroying","settled"];
  const receipts=["none","transferred","delivered","recovered","disposed"];
  function abstract(s,e){
    const n={...s,callbacks:[...s.callbacks],ledger:[...s.ledger]};
    const done=status=>({status,state:n});
    if(e.op==="allocate"){
      if(s.phase!=="vacant")return done("busy");
      if(s.g===MAX)return done("exhausted");
      n.g++;n.phase="prepared";n.callbacks=[0,0];return done("allocated");
    }
    if(e.op==="close"){n.closed=true;if(s.phase==="pending")n.phase="rejected";return done("closed");}
    if(e.op==="read"){
      if(!s.q)return done(s.closed?"eof":"empty");
      n.ledger[s.q-1]="delivered";n.q=0;return {status:"some",owner:s.q,state:n};
    }
    if(e.g!==s.g||s.phase==="vacant")return done("stale");
    switch(e.op){
      case "register":if(s.phase==="prepared"){n.phase=s.closed?"rejected":"pending";return done(s.closed?"closed":"registered");}break;
      case "begin":if(s.phase==="pending"&&s.callbacks[e.b]===0){n.callbacks[e.b]=1;return done("started");}break;
      case "finish":
        if(s.callbacks[e.b]!==1)return done("stale");
        n.callbacks[e.b]=2;
        if(s.phase!=="pending")return done("stale");
        if(s.q)return done("full");
        n.q=s.g;n.ledger[s.g-1]="transferred";n.phase="settled";return done("committed");
      case "cancel":if(s.phase==="pending"){n.phase="rejected";return done("cancelled");}break;
      case "recover":if(s.phase==="rejected"){n.ledger[s.g-1]="recovered";n.phase="settled";return done("recovered");}break;
      case "destroy_start":if(s.phase==="rejected"){n.phase="destroying";return done("claimed");}break;
      case "destroy_done":if(s.phase==="destroying"){n.ledger[s.g-1]="disposed";n.phase="settled";return done("disposed");}break;
      case "retire":if(s.phase==="settled"&&!s.callbacks.includes(1)){n.phase="vacant";n.callbacks=[0,0];return done("retired");}break;
      default:throw Error("unknown action");
    }
    return done("invalid");
  }
  function concrete(s,e,fault){
    const n={...s,receipts:[...s.receipts]};
    const done=status=>({status,state:n}), bit=1<<e.b;
    if(e.op==="allocate"){
      if(s.word!==0)return done("busy");
      if(s.g===MAX){
        if(fault!=="wrap_generation")return done("exhausted");
        n.g=0;
      }
      n.g++;n.word=1;n.issued=0;n.active=0;return done("allocated");
    }
    if(e.op==="close"){n.closed=true;if(s.word===2&&fault!=="close_loses_pending")n.word=3;return done("closed");}
    if(e.op==="read"){
      if(!s.buffer)return done(s.closed?"eof":"empty");
      n.receipts[s.buffer-1]=2;n.buffer=0;return {status:"some",owner:s.buffer,state:n};
    }
    if((s.g!==e.g&&!(fault==="stale_finish"&&e.op==="finish"))||s.word===0)return done("stale");
    switch(e.op){
      case "register":if(s.word===1){n.word=s.closed?3:2;return done(s.closed?"closed":"registered");}break;
      case "begin":if(s.word===2&&!((fault==="reissue_callback"?s.active:s.issued)&bit)){n.issued|=bit;n.active|=bit;return done("started");}break;
      case "finish":
        if(!(s.active&bit))return done("stale");
        n.active&=~bit;
        if(s.word!==2)return done("stale");
        if(s.buffer&&fault!=="overwrite_buffer")return done("full");
        n.buffer=s.g;n.receipts[s.g-1]=1;n.word=5;return done("committed");
      case "cancel":if(s.word===2||fault==="rollback_commit"&&s.word===5&&s.receipts[s.g-1]===1){n.word=3;return done("cancelled");}break;
      case "recover":if(s.word===3||fault==="recover_during_destroy"&&s.word===4){n.receipts[s.g-1]=3;n.word=5;return done("recovered");}break;
      case "destroy_start":if(s.word===3){n.word=4;return done("claimed");}break;
      case "destroy_done":if(s.word===4||fault==="repeat_destructor"&&s.word===5&&s.receipts[s.g-1]===4){n.receipts[s.g-1]=4;n.word=5;return done("disposed");}break;
      case "retire":if((s.word===5||fault==="early_destructor_reuse"&&s.word===4)&&(!s.active||fault==="early_callback_reuse")){n.word=0;n.issued=0;n.active=0;return done("retired");}break;
      default:throw Error("unknown action");
    }
    return done("invalid");
  }
  function project(s){
    if(!Number.isInteger(s.g)||s.g<0||s.g>MAX||!phases[s.word]||(s.active&~s.issued)||s.issued>3)return null;
    if(s.word===0&&(s.issued||s.active))return null;
    if(s.closed&&s.word===2)return null;
    if(s.receipts.some((r,i)=>!receipts[r]||(i>=s.g&&r!==0)||(i<s.g-1&&r===0)))return null;
    if(s.g&&((s.word===0||s.word===5)!==(s.receipts[s.g-1]!==0)))return null;
    const buffered=s.receipts.flatMap((r,i)=>r===1?[i+1]:[]);
    if(key(buffered)!==key(s.buffer?[s.buffer]:[]))return null;
    return {g:s.g,phase:phases[s.word],callbacks:[0,1].map(i=>s.active&(1<<i)?1:s.issued&(1<<i)?2:0),closed:s.closed,q:s.buffer,ledger:s.receipts.map(x=>receipts[x])};
  }
  function explore(fault=""){
    const queue=[{s:initialC,parent:-1,event:null}],seen=new Set([key(initialC)]),outcomes=new Set();
    let transitions=0,reusedWhileBuffered=false,maxEpoch=0;
    for(let i=0;i<queue.length;i++){
      const s=queue[i].s,a=project(s);
      if(!a)throw Error("invalid reachable state");
      maxEpoch=Math.max(maxEpoch,s.g);
      reusedWhileBuffered ||= s.buffer>0&&s.buffer<s.g;
      for(const e of actions){
        const expected=abstract(a,e),actual=concrete(s,e,fault),p=project(actual.state);
        transitions++;outcomes.add(e.op+":"+actual.status);
        if(!p||expected.status!==actual.status||expected.owner!==actual.owner||key(expected.state)!==key(p)){
          const trace=[e];for(let j=i;queue[j].parent>=0;j=queue[j].parent)trace.push(queue[j].event);
          return {violation:true,transitions,trace:trace.reverse()};
        }
        const k=key(actual.state);
        if(!seen.has(k)){seen.add(k);queue.push({s:actual.state,parent:i,event:e});}
      }
    }
    const required=["allocate:allocated","allocate:exhausted","finish:committed","finish:full","finish:stale","cancel:cancelled","recover:recovered","destroy_start:claimed","destroy_done:disposed","retire:retired","read:some","read:eof","read:empty"];
    if(required.some(x=>!outcomes.has(x))||maxEpoch!==MAX||!reusedWhileBuffered)throw Error("coverage incomplete");
    return {violation:false,states:queue.length,transitions,maxEpoch,reusedWhileBuffered};
  }
  const normal=explore();
  const faults=["wrap_generation","stale_finish","reissue_callback","close_loses_pending","overwrite_buffer","rollback_commit","recover_during_destroy","repeat_destructor","early_destructor_reuse","early_callback_reuse"].map(fault=>({fault,...explore(fault)}));
  if(normal.violation||faults.some(x=>!x.violation))throw Error("refinement or mutation gate failed");
  return {normal,faults,scope:"HOST_ONLY; one operation slot, three epochs, two callbacks per epoch, one buffered owner, atomic sequential steps; no production concurrency or compiler proof"};
}
console.log(JSON.stringify(settlementReuseModel(),null,2));
