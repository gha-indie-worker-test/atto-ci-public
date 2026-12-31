// Finite SC host model; no physical I/O, unbounded liveness or guest proof.
function verify(){
  // HOST_ONLY: one descriptor, three distinct records, one explicit flush.
  // A modeled host write makes one byte of progress; host flush is a separate event.
  const payload=["ab","C","de"], cap=2, budget=4;
  const initial={admitted:[],q:[],active:null,offset:0,bytes:"",sealed:false,failed:false,flush:null,shutdown:"pending"};
  const clone=s=>JSON.parse(JSON.stringify(s)), key=s=>JSON.stringify(s);
  const check=(b,m)=>{if(!b)throw Error(m)};
  const expected=s=>s.admitted.map(i=>payload[i]).join("");
  const retained=s=>s.q.reduce((n,i)=>n+payload[i].length,0)+(s.active===null?0:payload[s.active].length);
  function inv(s){
    check(new Set(s.admitted).size===s.admitted.length,"duplicate admission");
    check(new Set(s.q).size===s.q.length,"duplicate queue");
    check(s.active===null||!s.q.includes(s.active),"double ownership");
    check(s.q.length+Number(s.active!==null)<=cap&&retained(s)<=budget,"capacity");
    check(expected(s).startsWith(s.bytes),"byte order");
    check(s.active===null?s.offset===0:s.offset>=0&&s.offset<payload[s.active].length,"offset");
    check(!s.failed||s.q.length===0,"abort retained queued records");
    if(!s.failed){
      const complete=s.admitted.slice(0,s.admitted.length-s.q.length-Number(s.active!==null));
      check(JSON.stringify([...complete,...(s.active===null?[]:[s.active]),...s.q])===JSON.stringify(s.admitted),"FIFO ownership");
      check(s.bytes===complete.map(i=>payload[i]).join("")+(s.active===null?"":payload[s.active].slice(0,s.offset)),"delivery conservation");
    }
    if(s.flush){
      check(s.flush.target<=s.admitted.length,"flush cut");
      if(s.flush.status==="ok")check(s.bytes.length>=s.admitted.slice(0,s.flush.target).map(i=>payload[i]).join("").length,"flush overtook bytes");
      if(s.failed)check(s.flush.status!=="pending","unsettled flush after abort");
    }
    if(s.shutdown==="ok")check(s.sealed&&!s.failed&&s.active===null&&s.q.length===0&&s.bytes===expected(s),"premature shutdown success");
    if(s.shutdown==="failed")check(s.sealed&&s.failed,"false shutdown failure");
  }
  function next(s){
    const out=[]; const add=(op,f)=>{const t=clone(s);f(t);out.push([op,t]);};
    if(s.shutdown!=="pending"&&s.active===null)return out;
    if(!s.sealed&&!s.failed&&s.admitted.length<payload.length){
      const i=s.admitted.length;
      if(s.q.length+Number(s.active!==null)<cap&&retained(s)+payload[i].length<=budget)add("admit",t=>{t.admitted.push(i);t.q.push(i);});
    }
    if(!s.failed&&s.active===null&&s.q.length)add("start",t=>{t.active=t.q.shift();});
    if(!s.failed&&s.active!==null)add("byte",t=>{t.bytes+=payload[t.active][t.offset++];if(t.offset===payload[t.active].length){t.active=null;t.offset=0;}});
    if(!s.sealed&&!s.failed&&!s.flush)add("flush-request",t=>{t.flush={target:t.admitted.length,status:"pending"};});
    if(!s.failed&&s.flush?.status==="pending"&&s.bytes.length>=s.admitted.slice(0,s.flush.target).map(i=>payload[i]).join("").length)add("flush-host-completion",t=>{t.flush.status="ok";});
    if(!s.sealed)add("seal",t=>{t.sealed=true;});
    if(!s.failed&&s.shutdown==="pending")add("sink-error-or-deadline",t=>{t.failed=true;t.sealed=true;t.q=[];if(t.flush?.status==="pending")t.flush.status="failed";t.shutdown="failed";});
    if(s.failed&&s.active!==null)add("late-physical-retirement",t=>{t.active=null;t.offset=0;});
    if(s.sealed&&!s.failed&&s.active===null&&s.q.length===0&&s.shutdown==="pending")add("shutdown-host-flush",t=>{if(t.flush?.status==="pending")t.flush.status="ok";t.shutdown="ok";});
    return out;
  }
  function edge(s,op,t){
    inv(t);check(!s.failed||t.failed,"failure not sticky");
    if(s.flush?.status==="failed")check(t.flush?.status==="failed","failed barrier changed");
    if(s.flush?.status==="ok")check(t.flush?.status==="ok","completed barrier changed");
    if(s.shutdown!=="pending")check(t.shutdown===s.shutdown,"terminal outcome changed");
    if(s.sealed)check(t.admitted.length===s.admitted.length,"post-seal admission");
    check(t.bytes.startsWith(s.bytes),"physical prefix rollback");
    if(op==="sink-error-or-deadline"&&s.active!==null)check(t.active===s.active&&t.offset===s.offset,"early physical retirement");
    if(op==="late-physical-retirement")check(t.active===null&&t.shutdown==="failed"&&t.bytes===s.bytes,"late retirement changed outcome");
    if(s.flush?.status==="pending"&&t.flush?.status==="ok")check(op==="flush-host-completion"||op==="shutdown-host-flush","flush without host completion");
    if(s.shutdown==="pending"&&t.shutdown==="ok")check(op==="shutdown-host-flush","shutdown without host flush");
  }
  const seen=new Map([[key(initial),initial]]), work=[initial];
  let transitions=0,late=0,flushes=0,shutdowns=0,partial=0;
  for(let i=0;i<work.length;i++){
    const s=work[i];inv(s);
    for(const [op,t] of next(s)){edge(s,op,t);transitions++;if(op==="late-physical-retirement")late++;if(op==="flush-host-completion")flushes++;if(op==="shutdown-host-flush")shutdowns++;if(op==="byte"&&t.active!==null)partial++;
      const k=key(t);if(!seen.has(k)){seen.set(k,t);work.push(t);}
    }
  }
  const controls=[
    ["flush-before-delivery",s=>s.flush?.status==="pending"&&s.bytes.length<s.admitted.slice(0,s.flush.target).map(i=>payload[i]).join("").length,"flush-host-completion",t=>{t.flush.status="ok";}],
    ["flush-without-host",s=>s.flush?.status==="pending"&&s.bytes.length>=s.admitted.slice(0,s.flush.target).map(i=>payload[i]).join("").length,"seal",t=>{t.flush.status="ok";}],
    ["abort-drops-active",s=>!s.failed&&s.active!==null,"sink-error-or-deadline",t=>{t.failed=true;t.sealed=true;t.q=[];t.active=null;t.offset=0;if(t.flush?.status==="pending")t.flush.status="failed";t.shutdown="failed";}],
    ["late-retire-reports-success",s=>s.failed&&s.active!==null,"late-physical-retirement",t=>{t.active=null;t.offset=0;t.shutdown="ok";}],
    ["late-flush-reports-success",s=>s.failed&&s.flush?.status==="failed","flush-host-completion",t=>{t.flush.status="ok";}],
    ["wrong-byte-after-partial",s=>!s.failed&&s.active!==null&&s.offset>0,"byte",t=>{t.bytes+="X";}],
    ["exit-without-host-flush",s=>s.sealed&&!s.failed&&s.shutdown==="pending"&&s.active===null&&s.q.length===0,"seal",t=>{t.shutdown="ok";}]
  ];
  for(const [name,find,op,mutate] of controls){const s=work.find(find);check(s,`unreachable control ${name}`);const t=clone(s);mutate(t);let caught=false;try{edge(s,op,t);}catch{caught=true;}check(caught,`surviving control ${name}`);}
  check(late>0&&flushes>0&&shutdowns>0&&partial>0,"vacuous coverage");
  return {states:work.length,transitions,late,flushes,shutdowns,partial,negativeControls:controls.length,guestExecutions:0};
}
console.log(JSON.stringify(verify()));
