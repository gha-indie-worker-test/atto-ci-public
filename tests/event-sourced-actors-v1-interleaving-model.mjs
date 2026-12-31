// Independent bounded model, not SQLite or compiler refinement.
function checkJournalInterleavings(){
  const actions = [
    {kind:"append",id:"a",delta:7,epoch:1,rev:0},
    {kind:"append",id:"b",delta:8,epoch:1,rev:0},
    {kind:"append",id:"a",delta:8,epoch:1,rev:0},
    {kind:"append",id:"a",delta:7,epoch:1,rev:0},
    {kind:"append",id:"b",delta:8,epoch:2,rev:0}
  ];
  const clone=x=>JSON.parse(JSON.stringify(x)), key=x=>JSON.stringify(x);
  const modes=["commit","rollback","lostReply"];
  function expected(s,a){
    if(a.epoch!==s.epoch)return "STALE";
    const old=s.events.find(e=>e.id===a.id);
    if(old)return old.delta===a.delta?"DUPLICATE":"CONFLICT";
    if(a.rev!==s.events.length)return "REVISION";
    return "ADMIT";
  }
  function verify(before,after,a,decision,mode){
    const want=expected(before,a);
    const shouldCommit=want==="ADMIT"&&mode!=="rollback";
    const status=want==="ADMIT"?(mode==="rollback"?"ROLLED_BACK":mode==="lostReply"?"UNKNOWN":"COMMITTED"):want;
    if(decision!==status)return "nonlinearizable response";
    const history=before.events.concat(shouldCommit?[{id:a.id,delta:a.delta,epoch:a.epoch,seq:before.events.length+1}]:[]);
    if(key(after.events)!==key(history))return "nonlinearizable append";
    if(key(after.receipts)!==key(history.map(e=>({id:e.id,delta:e.delta,seq:e.seq}))))return "receipt atomicity";
    if(key(after.outbox)!==key(history.map(e=>e.id)))return "outbox atomicity";
    return null;
  }
  function explore(pair, outcomes, mutant){
    let initial={epoch:1,events:[],receipts:[],outbox:[],lock:-1,pc:[0,0],decisions:[null,null],rotated:false};
    const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);
    let transitions=0,terminal=0;
    for(let i=0;i<queue.length;i++){
      const {s,trace}=queue[i];
      if(s.rotated&&s.pc.every(p=>p===2))terminal++;
      const enabled=[];
      if(!s.rotated&&(s.lock===-1||mutant==="rotateOutsideLock"))enabled.push(2);
      for(let w=0;w<2;w++)if(s.pc[w]===0&&(s.lock===-1||mutant==="releaseAfterCheck"))enabled.push(w);
      else if(s.pc[w]===1)enabled.push(w);
      for(const w of enabled){
        const t=clone(s);let bad=null,op;
        if(w===2){t.epoch=2;t.rotated=true;op="rotate";}
        else if(s.pc[w]===0){
          t.decisions[w]=expected(s,pair[w]);t.pc[w]=1;
          if(mutant!=="releaseAfterCheck")t.lock=w;
          op="check "+w+" "+t.decisions[w];
        } else {
          const a=pair[w],mode=outcomes[w],d=s.decisions[w];
          let result=d;
          if(d==="ADMIT"){
            result=mode==="rollback"?"ROLLED_BACK":mode==="lostReply"?"UNKNOWN":"COMMITTED";
            if(mode!=="rollback"||mutant==="partialRollback"){
              const seq=t.events.length+1;
              t.events.push({id:a.id,delta:a.delta,epoch:a.epoch,seq});
              t.receipts.push({id:a.id,delta:a.delta,seq});
              t.outbox.push(a.id);
            }
          }
          bad=verify(s,t,a,result,mode);t.pc[w]=2;if(t.lock===w)t.lock=-1;
          op="finish "+w+" "+result;
        }
        transitions++;
        if(bad)return {violation:bad,trace:[...trace,op],transitions,states:seen.size};
        const k=key(t);if(!seen.has(k)){seen.add(k);queue.push({s:t,trace:[...trace,op]});}
      }
    }
    if(!terminal)throw Error("no terminal schedule");
    return {states:seen.size,transitions,terminal,violation:null};
  }
  const mutants=["releaseAfterCheck","rotateOutsideLock","partialRollback"];
  const witnesses={};let states=0,transitions=0,terminal=0,scenarios=0;
  for(const a of actions)for(const b of actions)for(const x of modes)for(const y of modes){
    const pair=[a,b],outcomes=[x,y];const r=explore(pair,outcomes,null);
    if(r.violation)throw Error(JSON.stringify(r));
    states+=r.states;transitions+=r.transitions;terminal+=r.terminal;scenarios++;
    for(const m of mutants)if(!witnesses[m]){
      const q=explore(pair,outcomes,m);if(q.violation)witnesses[m]={pair,outcomes,...q};
    }
  }
  if(Object.keys(witnesses).length!==mutants.length)throw Error("surviving mutant");
  return {status:"PASS",scenarios,states,transitions,terminal,witnesses,bounds:"two writers, one rotation, five command shapes, three completion modes per writer; no liveness or implementation refinement"};
}
console.log(JSON.stringify(checkJournalInterleavings(), null, 2));
