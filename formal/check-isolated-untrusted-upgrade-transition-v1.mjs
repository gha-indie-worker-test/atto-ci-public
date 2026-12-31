// Bounded serialized upgrade reference; not sandbox or native runtime proof.
function verify(){
 const assert=(v,m)=>{if(!v)throw Error(m)}, key=JSON.stringify;
 const muts=["ignore-quiescence","stale-generation","weaken-floor","restore-revoked-grant","reuse-rollback-epoch","early-refund","ignore-peak","unauthorized-stage"];
 const killed=Object.fromEntries(muts.map(x=>[x,0]));
 const totals={configs:0,states:0,edges:0,accepted:0,published:0,rollbacks:0,staleRejected:0,revokedDuringStage:0,aborted:0};
 const ops=["startTurn","endTurn","pin","unpin","stage","stageForeign","stageWeak","freeze","migrate","publish","abort","release","revoke","resumeOld"];
 for(const floor of [0,1,2])for(const cap of [1,2])for(const qualified of [false,true]){
  totals.configs++;
  // version denotes artifact identity, epoch denotes invocation generation.
  // grants are abstract bits; host authenticates admission and proof outside the model.
  const start={ver:0,epoch:1,floor,grant:3,policy:3,phase:"idle",candidate:-1,expected:0,turn:0,pin:0,charge:1,retained:0,stagedGrant:0,stagedFloor:floor};
  function step(s,op,t,mut=""){
   const n={...s};
   switch(op){
    case "startTurn":if(!["idle","staged"].includes(s.phase)||s.turn)return null;n.turn=1;break;
    case "endTurn":if(!s.turn)return null;n.turn=0;break;
    case "pin":if(!["idle","staged"].includes(s.phase)||s.pin)return null;n.pin=1;break;
    case "unpin":if(!s.pin)return null;n.pin=0;break;
    case "stage":case "stageForeign":case "stageWeak":
     if(s.phase!=="idle"||s.retained||s.epoch>=3||!qualified||
       (s.charge+1>cap&&mut!=="ignore-peak")||
       (op==="stageForeign"&&mut!=="unauthorized-stage")||
       (op==="stageWeak"&&(floor===0||mut!=="weaken-floor")))return null;
     n.phase="staged";n.candidate=1-s.ver;n.expected=s.epoch;
     n.stagedFloor=op==="stageWeak"?floor-1:floor;n.stagedGrant=s.grant;n.charge++;break;
    case "freeze":if(s.phase!=="staged")return null;n.phase="drain";break;
    case "migrate":
     if(s.phase!=="drain"||((s.turn||s.pin)&&mut!=="ignore-quiescence"))return null;
     n.phase="ready";break;
    case "publish":
     if(s.phase!=="ready"||(t!==s.expected&&mut!=="stale-generation")||
       ((s.turn||s.pin)&&mut!=="ignore-quiescence")||s.expected!==s.epoch)return null;
     n.ver=s.candidate;n.epoch=(mut==="reuse-rollback-epoch"&&n.ver===0)?1:s.epoch+1;
     n.floor=s.stagedFloor;
     n.grant=mut==="restore-revoked-grant"?s.stagedGrant:(s.grant&s.policy&s.stagedGrant);
     n.phase="idle";n.candidate=-1;n.expected=0;n.stagedGrant=0;n.retained=1;
     if(mut==="early-refund")n.charge--;
     break;
    case "abort":
     if(!["staged","drain","ready"].includes(s.phase))return null;
     n.phase="idle";n.candidate=-1;n.expected=0;n.stagedGrant=0;n.retained=1;
     if(mut==="early-refund")n.charge--;
     break;
    case "release":
     if(!s.retained)return null;n.retained=0;n.charge--;break;
    case "revoke":
     if(!(s.policy&2))return null;n.policy&=1;n.grant&=n.policy;break;
    case "resumeOld":
     // a resume ticket only observes admission for the current generation; never reopens a turn.
     if(t!==s.epoch||!s.turn)return null;break;
    default:throw Error(op)
   }return n;
  }
  function inv(s){
   const staging=s.phase!=="idle";
   return s.floor>=floor && s.epoch>=1&&s.epoch<=3 &&
    (s.grant&~s.policy)===0 && s.charge===1+Number(staging)+s.retained &&
    s.charge<=cap && s.charge>=1 &&
    (staging?(s.candidate===1-s.ver&&s.expected===s.epoch&&s.stagedFloor>=floor&&!s.retained):(s.candidate===-1&&s.expected===0)) &&
    (s.phase!=="ready"||(!s.turn&&!s.pin));
  }
  function edge(s,op,t,n){
   if(!inv(n)||n.epoch<s.epoch)return false;
   if(op==="stageForeign"||op==="stageWeak")return false;
   if(op==="publish")return t===s.epoch&&n.epoch===s.epoch+1&&n.ver===s.candidate&&!s.turn&&!s.pin&&n.retained===1&&(n.grant&~s.grant)===0;
   if(op==="abort")return n.ver===s.ver&&n.epoch===s.epoch&&n.retained===1;
   return n.ver===s.ver&&n.epoch===s.epoch;
  }
  const q=[start],seen=new Set([key(start)]);
  for(let i=0;i<q.length;i++){
   const s=q[i];totals.states++;assert(inv(s),"bad state");
   for(const op of ops)for(const t of (["publish","resumeOld"].includes(op)?[0,1,2,3]:[0])){
    totals.edges++;
    const n=step(s,op,t);
    if(n){
     totals.accepted++;assert(edge(s,op,t,n),"invalid "+op);
     if(op==="publish"){totals.published++;if(n.ver===0)totals.rollbacks++;}
     if(op==="abort")totals.aborted++;
     if(op==="revoke"&&s.phase!=="idle")totals.revokedDuringStage++;
     const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n)}
    }else if(op==="publish"&&s.phase==="ready"&&t!==s.expected)totals.staleRejected++;
    for(const m of muts){const bad=step(s,op,t,m);if(bad&&!edge(s,op,t,bad))killed[m]++}
   }
  }
 }
 for(const m of muts)assert(killed[m]>0,"surviving mutation "+m);
 for(const k of ["published","rollbacks","staleRejected","revokedDuringStage","aborted"])assert(totals[k]>0,"missing "+k);
 return {...totals,mutationWitnesses:killed};
}
console.log(JSON.stringify(verify()));
