// Backend-neutral arbitration and retained source credits; not a concrete OS or runtime proof.
function verifyDualSource(){
 const init={closed:false,phase:"idle",io:"none",timer:"none",winner:"none",accepted:0,returned:0,receipts:0,ioAccepted:0,ioReturned:0,timerAccepted:0,timerReturned:0};
 const events=["admit","arm_io","arm_timer","io_ready","timer_due","cancel","stop","io_terminal","timer_terminal","io_ack","timer_ack","publish","dispatch","finish"];
 const assert=(b,m)=>{if(!b)throw Error(m)},key=JSON.stringify;
 const live=x=>Number(x==="armed"||x==="terminal");
 const done=s=>s.closed&&s.accepted===s.returned&&!live(s.io)&&!live(s.timer);
 function step(s,e){
  const n={...s};
  function select(w){n.winner=w;n.phase="selected";}
  if(e==="admit"&&!s.closed&&s.phase==="idle"){n.phase="waiting";n.accepted=1;}
  if(e==="arm_io"&&!s.closed&&s.phase==="waiting"&&s.io==="none"){n.io="armed";n.ioAccepted=1;}
  if(e==="arm_timer"&&!s.closed&&s.phase==="waiting"&&s.timer==="none"){n.timer="armed";n.timerAccepted=1;}
  if(e==="io_ready"&&s.io==="armed"){n.io="terminal";if(!s.closed&&s.phase==="waiting")select("io");}
  if(e==="timer_due"&&s.timer==="armed"){n.timer="terminal";if(!s.closed&&s.phase==="waiting")select("timer");}
  if(e==="cancel"&&!s.closed&&s.phase==="waiting")select("cancel");
  if(e==="io_terminal"&&s.io==="armed"&&(s.closed||s.phase!=="waiting"))n.io="terminal";
  if(e==="timer_terminal"&&s.timer==="armed"&&(s.closed||s.phase!=="waiting"))n.timer="terminal";
  if(e==="io_ack"&&s.io==="terminal"){n.io="released";n.ioReturned=1;}
  if(e==="timer_ack"&&s.timer==="terminal"){n.timer="released";n.timerReturned=1;}
  if(e==="publish"&&!s.closed&&s.phase==="selected")n.phase="queued";
  if(e==="dispatch"&&!s.closed&&s.phase==="queued"){n.phase="running";n.receipts=1;}
  if(e==="finish"&&s.phase==="running"){n.phase="settled";n.returned=1;}
  if(e==="stop"&&!s.closed){n.closed=true;if(["waiting","selected","queued"].includes(s.phase)){n.phase="settled";n.returned=1;}}
  return n;
 }
 function check(s,e,n){
  assert(n.accepted===Number(["waiting","selected","queued","running"].includes(n.phase))+n.returned,"continuation conservation");
  assert(n.ioAccepted===live(n.io)+n.ioReturned&&n.timerAccepted===live(n.timer)+n.timerReturned,"source conservation");
  assert([n.accepted,n.returned,n.receipts,n.ioAccepted,n.ioReturned,n.timerAccepted,n.timerReturned].every(x=>x===0||x===1),"bounded receipts");
  assert(n.receipts<=n.accepted,"receipt without admission");
  if(s.winner!=="none")assert(n.winner===s.winner,"winner changed");
  if(n.winner!==s.winner)assert(s.phase==="waiting"&&!s.closed&&({io_ready:"io",timer_due:"timer",cancel:"cancel"}[e]===n.winner),"invalid selection");
  if(n.receipts!==s.receipts)assert(e==="dispatch"&&!s.closed&&s.phase==="queued"&&n.winner!=="none","invalid dispatch");
  if(s.closed)assert(n.closed&&n.accepted===s.accepted&&n.ioAccepted===s.ioAccepted&&n.timerAccepted===s.timerAccepted&&n.receipts===s.receipts,"closed admission");
  if(n.ioReturned>s.ioReturned)assert(e==="io_ack"&&s.io==="terminal","implicit I/O release");
  if(n.timerReturned>s.timerReturned)assert(e==="timer_ack"&&s.timer==="terminal","implicit timer release");
  if(e==="stop")assert(n.io===s.io&&n.timer===s.timer,"STOP dropped source");
  if(s.phase==="running"&&e!=="finish")assert(n.phase==="running"&&n.returned===s.returned,"running release");
  if(s.phase==="settled")assert(n.phase==="settled"&&n.receipts===s.receipts,"settled resurrection");
  if(done(n))assert(n.phase==="idle"||n.phase==="settled","premature done");
 }
 const q=[init],seen=new Set([key(init)]);let transitions=0,blockedDone=0,drainChecks=0;
 for(let i=0;i<q.length;i++){
  const s=q[i];if(s.closed&&!done(s)){blockedDone++;const rank=2*Number(s.io==="armed")+Number(s.io==="terminal")+2*Number(s.timer==="armed")+Number(s.timer==="terminal")+Number(s.phase==="running");assert(events.some(e=>{const n=step(s,e);const nr=2*Number(n.io==="armed")+Number(n.io==="terminal")+2*Number(n.timer==="armed")+Number(n.timer==="terminal")+Number(n.phase==="running");return nr<rank;}),"no drain choice");drainChecks++;}
  for(const e of events){const n=step(s,e);check(s,e,n);transitions++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 }
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},init);
 const prefix=["admit","arm_io","arm_timer"];
 const a=trace(...prefix,"io_ready","timer_due","publish","dispatch","finish","stop");assert(a.winner==="io"&&a.receipts===1&&!done(a),"I/O wins; cleanup retained");
 const b=trace(...prefix,"timer_due","io_ready","publish","dispatch","finish","stop");assert(b.winner==="timer"&&b.receipts===1&&!done(b),"timer wins");
 const c=trace(...prefix,"cancel","io_ready","timer_due","publish","dispatch","finish","stop","io_ack","timer_ack");assert(c.winner==="cancel"&&done(c),"cancel wins");
 const d=trace(...prefix,"stop","io_ready","timer_due");assert(d.winner==="none"&&!done(d)&&d.receipts===0,"stop before settlement");
 const f=trace(...prefix,"io_ready","publish","dispatch","stop");assert(!done(f)&&f.phase==="running","active callback retained");
 const g=trace(...prefix,"io_ready","publish","stop","io_ack","timer_terminal","timer_ack");assert(done(g)&&g.receipts===0,"queued stop");
 const bad=[[a,"timer_due",{...a,winner:"timer"}],[d,"stop",{...d,io:"released",ioReturned:1}],[f,"stop",{...f,phase:"settled",returned:1}],[b,"dispatch",{...b,receipts:0}]];
 for(const [s,e,n] of bad){let rejected=false;try{check(s,e,n)}catch{rejected=true}assert(rejected,"mutation survived");}
 return {subject:"bounded_timer_io_settlement_reference",states:seen.size,transitions,blockedDone,drainChecks,trace_controls:6,mutation_controls:4,backend_refinement:"NOT_PROVEN"};
}
console.log(JSON.stringify(verifyDualSource()));
