// Candidate host-only finite model: durable intent and provider receipt are separate stores.
// Provider atomically records outcome with effect; cancellation installs a no-effect tombstone.
// Two operation IDs, three desired generations, two epochs; no distributed or physical durability proof.
function verifyRecovery(mutant="none") {
  // d, generation, epoch, actual, dirty, last id, pending, intents, provider receipts, durable settlements, volatile reply, physical effects
  const initial=[0,0,0,0,0,0,0,[],[],[],null,0], key=JSON.stringify, q=[initial], seen=new Set([key(initial)]);
  const assert=(x,m)=>{if(!x)throw Error(m)};
  let transitions=0,crashes=0,applied=0,cancelled=0,replays=0,settled=0,staleReplies=0,late=0,handoffs=0,progress=0;
  function step(s,k,id=0){
    const [d,g,e,a,dirty,n,p,intents,receipts,done,reply,count]=s;
    const t=s.slice();
    if(k==="change"&&g<2){t[0]=1-d;t[1]++;t[4]=1;}
    if(k==="handoff"&&e<1)t[2]++;
    if(k==="crash"){t[10]=null;if(mutant==="lost_intent")t[6]=0;}
    if(k==="observe"&&!p&&a===d)t[4]=0;
    if(k==="admit"&&!p&&dirty&&a!==d&&n<2){
      t[5]=n+1;t[6]=n+1;t[7]=[...intents,[g,d,e]];t[8]=[...receipts,0];t[9]=[...done,0];
    }
    if(k==="effect"&&id>0&&id<=n){
      const old=receipts[id-1];
      if(old===0&&p===id||old===1&&mutant==="duplicate_effect"){
        t[3]=intents[id-1][1];t[11]++;t[8]=receipts.slice();t[8][id-1]=1;
      }
      if(t[8][id-1])t[10]=[id,t[8][id-1]];
    }
    if(k==="cancel"&&id===p&&p>0){
      if(receipts[id-1]===0){t[8]=receipts.slice();if(mutant!=="no_tombstone")t[8][id-1]=2;t[10]=[id,2];}
      else t[10]=[id,receipts[id-1]];
    }
    if(k==="lookup"&&id>0&&id<=n&&receipts[id-1])t[10]=[id,receipts[id-1]];
    if(k==="settle"&&p&&reply&&(reply[0]===p||mutant==="stale_reply")&&
       (receipts[reply[0]-1]===reply[1]||mutant==="no_tombstone")){
      t[9]=done.slice();t[9][p-1]=reply[1];t[6]=0;t[10]=null;
      if(mutant==="clear_newer"||intents[p-1][0]===g&&a===d)t[4]=0;
    }
    return t;
  }
  function add(t){transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);}}
  for(let i=0;i<q.length;i++){
    const s=q[i], [d,g,e,a,dirty,n,p,intents,receipts,done,reply,count]=s;
    assert(n===intents.length&&n===receipts.length&&n===done.length,"ledger shape");
    assert(count===receipts.filter(x=>x===1).length,"physical effect not exactly once");
    assert(a===d||dirty,"divergence lost");
    for(let j=0;j<n;j++){assert(!done[j]||done[j]===receipts[j],"settlement without matching durable provider receipt");assert(done[j]||p===j+1,"unsettled durable intent lost");}
    for(const k of ["change","handoff","crash","observe","admit","effect","cancel","lookup","settle"]){
      for(const id of ["effect","cancel","lookup"].includes(k)?[0,1,2,3]:[0]){
        const t=step(s,k,id);
        if(k==="crash"){if(reply)crashes++;assert(t[6]===p&&t[10]===null&&key(t[7])===key(intents)&&key(t[8])===key(receipts)&&key(t[9])===key(done)&&t[11]===count,"crash lost durable intent or receipt");}
        if(k==="handoff"&&t[2]!==e){handoffs++;assert(t[6]===p&&key(t[7])===key(intents),"handoff lost intent");}
        if(k==="effect"){
          if(id>0&&id<=n&&receipts[id-1]===0&&p===id){applied++;assert(t[11]===count+1&&t[8][id-1]===1,"first effect missing receipt");}
          else {if(id>0&&id<=n&&receipts[id-1])replays++;assert(t[11]===count&&t[3]===a,"replay repeated effect");}
        }
        if(k==="cancel"&&id===p&&p&&receipts[p-1]===0){cancelled++;assert(t[8][p-1]===2&&t[3]===a,"cancel lacks durable no-effect tombstone");}
        if(k==="settle"){
          const expected=p&&reply&&reply[0]===p&&receipts[p-1]===reply[1];
          if(!expected){if(p&&reply&&reply[0]!==p)staleReplies++;assert(key(t)===key(s),"stale receipt settled wrong intent");}
          else{settled++;assert(t[6]===0&&t[9][p-1]===receipts[p-1]&&t[3]===a,"bad settlement");if(intents[p-1][0]!==g){late++;assert(t[4]===1,"older receipt cleared newer generation");}}
        }
        add(t);
      }
    }
    let t=step(s,"crash");
    if(t[6]){const id=t[6],oldGeneration=t[7][id-1][0];t=step(t,"effect",id);t=step(t,"lookup",id);t=step(t,"settle");if(oldGeneration!==t[1])assert(t[4]===1,"older receipt cleared newer generation");}
    if(t[0]!==t[3]&&t[5]<2){t=step(t,"admit");const id=t[6];t=step(t,"effect",id);t=step(t,"lookup",id);t=step(t,"settle");}
    if(t[0]===t[3]){t=step(t,"observe");assert(t[4]===0&&!t[6],"recovery did not quiesce");progress++;}
    else assert(t[5]===2&&!t[6],"achievable recovery failed");
  }
  assert(crashes&&applied&&cancelled&&replays&&settled&&staleReplies&&late&&handoffs&&progress,"vacuous");
  return {states:seen.size,transitions,crashes,applied,cancelled,replays,settled,staleReplies,late,handoffs,progress};
}
const result=verifyRecovery();
for(const [m,w] of Object.entries({"lost_intent":"crash lost durable intent or receipt","duplicate_effect":"replay repeated effect","no_tombstone":"cancel lacks durable no-effect tombstone","stale_reply":"stale receipt settled wrong intent","clear_newer":"older receipt cleared newer generation"})){let caught=false;try{verifyRecovery(m)}catch(e){if(e.message!==w)throw e;caught=true;console.log(m+": "+e.message)}if(!caught)throw Error("surviving mutant "+m);}
console.log(JSON.stringify(result));
