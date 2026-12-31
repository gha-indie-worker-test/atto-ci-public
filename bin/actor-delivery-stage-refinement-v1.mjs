// Source-free bounded serial reference. Not an actor runtime or guest proof.
function exploreDeliveryStages() {
  // Two message identities per generation; one active handler at a time.
  // Durable work remains a liability after a successful handler return.
  const initial = {epoch:1, mode:"open", rows:["unused","unused","unused","unused"]};
  const operations = ["admit","dispatch","complete","fail","persist","ack","close","abort","retire","restart"];
  const owner = i => 1 + Math.floor(i/2);
  const terminal = p => ["acked","failed","discarded","retired_after_processing","retired_after_persist"].includes(p);
  const pending = p => ["queued","running","processed","durable"].includes(p);
  const key = JSON.stringify;
  const fail = message => { throw Error(message); };
  function step(s,op,i,epoch) {
    const n = {...s,rows:[...s.rows]};
    if(epoch!==s.epoch) return n;
    const p=s.rows[i];
    if(op==="close" && s.mode==="open") n.mode="drain";
    else if(op==="abort" && s.mode!=="abort") {
      n.mode="abort";
      n.rows=n.rows.map(x=>x==="queued"?"discarded":x);
    } else if(op==="restart" && s.mode!=="open" && s.epoch<2 && !s.rows.some(pending)) {
      n.epoch++;
      n.mode="open";
    } else if(owner(i)===s.epoch) {
      if(op==="admit" && p==="unused" && s.mode==="open" && s.rows.filter(pending).length<2) n.rows[i]="queued";
      else if(op==="dispatch" && p==="queued" && s.mode!=="abort" && !s.rows.includes("running")) n.rows[i]="running";
      else if(op==="complete" && p==="running") n.rows[i]="processed";
      else if(op==="fail" && p==="running") n.rows[i]="failed";
      else if(op==="persist" && p==="processed" && s.mode!=="abort") n.rows[i]="durable";
      else if(op==="ack" && p==="durable" && s.mode!=="abort") n.rows[i]="acked";
      else if(op==="retire" && s.mode==="abort" && ["running","processed","durable"].includes(p))
        n.rows[i]=p==="running"?"failed":p==="processed"?"retired_after_processing":"retired_after_persist";
    }
    return n;
  }
  function verify(s,op,i,epoch,n) {
    if(n.rows.filter(pending).length>2 || n.rows.filter(x=>x==="running").length>1) fail("capacity");
    if(n.mode==="abort" && n.rows.includes("queued")) fail("abort left queue");
    if(n.rows.some((p,j)=>pending(p)&&owner(j)!==n.epoch)) fail("old-generation liability");
    if(epoch!==s.epoch && key(s)!==key(n)) fail("stale action changed state");
    if(n.epoch!==s.epoch && (s.mode==="open"||s.rows.some(pending)||n.epoch!==s.epoch+1)) fail("early restart");
    for(let j=0;j<s.rows.length;j++) {
      const a=s.rows[j], b=n.rows[j];
      if(terminal(a)&&a!==b) fail("terminal receipt rewritten");
      if(a!=="unused" && b==="unused") fail("accepted identity lost");
      if(a==="unused" && b!=="unused" && (b!=="queued" || op!=="admit" || s.mode!=="open" || j!==i)) fail("phantom admission");
      if(b==="acked" && a!=="acked" && (a!=="durable"||op!=="ack"||s.mode==="abort"||j!==i)) fail("premature ack");
      if(b==="durable" && a!=="durable" && (a!=="processed"||op!=="persist"||s.mode==="abort"||j!==i)) fail("premature durable");
      if(b==="processed" && a!=="processed" && (a!=="running"||op!=="complete"||j!==i)) fail("premature processing");
    }
  }
  const states=[initial],seen=new Set([key(initial)]);let transitions=0;
  for(let at=0;at<states.length;at++) for(const op of operations) for(let i=0;i<4;i++) for(const epoch of [1,2]) {
    const s=states[at],n=step(s,op,i,epoch);
    verify(s,op,i,epoch,n);transitions++;
    const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n);}
  }
  const admitted=step(initial,"admit",0,1);
  const running=step(admitted,"dispatch",0,1);
  const processed=step(running,"complete",0,1);
  const aborted=step(processed,"abort",0,1);
  const durable=step(processed,"persist",0,1);
  const mutations=[
    [admitted,"ack",0,1,{...admitted,rows:["acked",...admitted.rows.slice(1)]}],
    [running,"persist",0,1,{...running,rows:["durable",...running.rows.slice(1)]}],
    [aborted,"restart",0,1,{...aborted,epoch:2,mode:"open"}],
    [durable,"ack",0,2,{...durable,rows:["acked",...durable.rows.slice(1)]}],
    [admitted,"abort",0,1,{...admitted,mode:"abort",rows:[...initial.rows]}]
  ];
  let caught=0;for(const m of mutations){try{verify(...m);}catch{caught++;}}
  if(caught!==mutations.length)fail("mutation control survived");
  if(!states.some(s=>s.rows.includes("acked"))||!states.some(s=>s.rows.includes("retired_after_persist"))||!states.some(s=>s.epoch===2))fail("nonvacuity");
  return {states:states.length,transitions,mutation_controls:caught,compiledGuestExecuted:false,nativeParityCertified:false};
}
console.log(JSON.stringify(exploreDeliveryStages()));
