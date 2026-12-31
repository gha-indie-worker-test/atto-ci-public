// Abstract single producer, one event per command, max three commands. No production deletion implemented.
function verifySnapshotHorizon(){
  const N=3, init={head:0,snapshot:0,horizon:0,receipts:[],accepted:[],acked:[]};
  const modes=["noSnapshot","skipSettlement","acceptExpired","reuseSequence","forgetHorizon","deleteAhead"];
  const clone=s=>JSON.parse(JSON.stringify(s));
  function edges(s,m="none"){
    const out=[],emit=(op,t,seq=0)=>out.push({op,t,seq});
    for(let n=1;n<=N;n++){
      if(n<=s.horizon&&m!=="acceptExpired"){emit("expired",clone(s),n);continue;}
      if(s.receipts.includes(n)&&m!=="reuseSequence"){emit("duplicate",clone(s),n);continue;}
      if(n===s.head+1||m==="acceptExpired"&&n<=s.horizon||m==="reuseSequence"&&s.receipts.includes(n)){
        const t=clone(s);t.head++;t.receipts.push(n);t.accepted.push(n);emit("commit",t,n);
      }
    }
    for(const n of s.receipts)if(!s.acked.includes(n)){
      const t=clone(s);t.acked.push(n);t.acked.sort((a,b)=>a-b);emit("settle",t,n);
    }
    if(s.head>s.snapshot)emit("snapshot",{...s,snapshot:s.head});
    for(let n=s.horizon+1;n<=s.head;n++){
      if((s.snapshot>=n||m==="noSnapshot")&&(s.receipts.filter(x=>x<=n).every(x=>s.acked.includes(x))||m==="skipSettlement")){
        const t=clone(s);t.horizon=n;t.receipts=t.receipts.filter(x=>x>n);
        if(m==="deleteAhead")t.receipts=t.receipts.filter(x=>x>n+1);
        emit("compact",t,n);
      }
    }
    emit("crash",{...clone(s),horizon:m==="forgetHorizon"?0:s.horizon});
    return out;
  }
  function valid(s,e){
    const t=e.t;
    if(t.horizon<s.horizon||t.horizon>t.snapshot||t.snapshot>t.head||t.head>N)return false;
    if(t.accepted.length!==t.head||new Set(t.accepted).size!==t.accepted.length||t.accepted.some((n,i)=>n!==i+1))return false;
    for(let n=1;n<=t.head;n++){
      if(n<=t.horizon){if(t.receipts.includes(n)||!t.acked.includes(n))return false;}
      else if(!t.receipts.includes(n))return false;
    }
    if(e.op==="commit"&&e.seq<=s.horizon)return false;
    if((e.op==="expired"||e.op==="duplicate"||e.op==="crash")&&JSON.stringify(s)!==JSON.stringify(t))return false;
    return true;
  }
  const states=[init],seen=new Set([JSON.stringify(init)]),witnesses=Object.fromEntries(modes.map(x=>[x,0]));let transitions=0;
  for(let i=0;i<states.length;i++){
    const s=states[i];
    for(const e of edges(s)){if(!valid(s,e))throw Error(e.op);transitions++;const k=JSON.stringify(e.t);if(!seen.has(k)){seen.add(k);states.push(e.t);}}
    for(const m of modes)for(const e of edges(s,m))if(!valid(s,e))witnesses[m]++;
  }
  if(Object.values(witnesses).some(n=>n===0))throw Error(JSON.stringify(witnesses));
  return {states:states.length,transitions,witnesses};
}
console.log(JSON.stringify(verifySnapshotHorizon(),null,2));
