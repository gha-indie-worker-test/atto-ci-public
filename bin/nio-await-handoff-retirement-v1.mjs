// Abstract single await per actor; models separate resource and wake escrow credits, not native refinement.
function verifyNioHandoff(){
 const initial=()=>({closed:false,phase:"idle",outcome:"none",io:0,wake:0,admitted:0,ioReturned:0,wakeReturned:0,published:0,callback:0});
 const events=["admit","ready","cancelled","stopped","pop","stop","plain_ack","transfer","release_io","publish","abort","dispatch","finish"];
 const key=JSON.stringify,assert=(v,m)=>{if(!v)throw Error(m);};
 const done=s=>s.closed&&s.io===0&&s.wake===0;
 function step(s,e){
  const n={...s};
  function returnIo(){n.io=0;n.ioReturned++;}
  function returnWake(){n.wake=0;n.wakeReturned++;}
  if(e==="admit"&&!s.closed&&s.phase==="idle"){n.phase="watching";n.io=1;n.wake=1;n.admitted=1;}
  if(["ready","cancelled","stopped"].includes(e)&&s.phase==="watching"){n.phase="terminal";n.outcome=e;}
  if(e==="pop"&&s.phase==="terminal")n.phase="delivered";
  if(e==="stop"&&!s.closed){n.closed=true;if(s.phase==="queued"){n.phase="settled";returnWake();}}
  if(e==="transfer"&&s.phase==="delivered"){
   if(s.closed){n.phase="settled";returnIo();returnWake();}
   else n.phase="transferred";
  }
  if(e==="release_io"&&s.phase==="transferred"){n.phase="escrow";returnIo();}
  if(e==="publish"&&s.phase==="escrow"){
   if(s.closed){n.phase="settled";returnWake();}
   else {n.phase="queued";n.published=1;}
  }
  if(e==="abort"&&s.phase==="escrow"){n.phase="settled";returnWake();}
  if(e==="dispatch"&&s.phase==="queued"&&!s.closed){n.phase="running";n.callback=1;}
  if(e==="finish"&&s.phase==="running"){n.phase="settled";returnWake();}
  return n;
 }
 function check(s,e,n){
  assert(n.admitted===n.io+n.ioReturned&&n.admitted===n.wake+n.wakeReturned,"credit conservation");
  assert([n.io,n.wake,n.admitted,n.ioReturned,n.wakeReturned,n.published,n.callback].every(x=>x===0||x===1),"bounded credits");
  assert(n.io===Number(["watching","terminal","delivered","transferred"].includes(n.phase)),"I/O phase");
  assert(n.wake===Number(["watching","terminal","delivered","transferred","escrow","queued","running"].includes(n.phase)),"wake phase");
  assert(n.callback<=n.published,"callback before publication");
  if(n.published>s.published)assert(e==="publish"&&s.phase==="escrow"&&!s.closed&&s.io===0&&s.wake===1,"publication authority");
  if(n.callback>s.callback)assert(e==="dispatch"&&!s.closed&&s.phase==="queued"&&s.io===0,"callback authority");
  if(s.closed)assert(n.closed&&n.admitted===s.admitted&&n.callback===s.callback&&n.published===s.published,"closed actor accepted work");
  if(s.outcome!=="none")assert(n.outcome===s.outcome,"terminal outcome changed");
  if(e==="plain_ack")assert(key(s)===key(n),"await bypass");
  if(e==="stop"&&["watching","terminal","delivered","transferred","escrow","running"].includes(s.phase))assert(n.io===s.io&&n.wake===s.wake,"stop released retained credit");
  if(done(n))assert(n.phase==="idle"||n.phase==="settled","early DONE");
  if(s.phase==="settled")assert(n.phase==="settled"&&n.io===0&&n.wake===0,"terminal resurrected");
 }
 const root=[initial(),initial()],q=[root],seen=new Set([key(root)]);let transitions=0,peerChecks=0;
 for(let i=0;i<q.length;i++)for(let a=0;a<2;a++)for(const e of events){const s=q[i],n=s.slice();n[a]=step(s[a],e);check(s[a],e,n[a]);assert(key(n[1-a])===key(s[1-a]),"peer changed");peerChecks++;transitions++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial());
 const a=trace("admit","stop","cancelled","pop","plain_ack");assert(!done(a)&&a.io===1&&a.wake===1,"STOP before completion");
 const b=trace("admit","ready","pop","stop");assert(!done(b)&&done(step(b,"transfer")),"READY before STOP");
 const c=trace("admit","cancelled","pop","stop");assert(!done(c)&&done(step(c,"transfer")),"CANCELLED before STOP");
 const d=trace("admit","ready","pop","transfer","stop","release_io");assert(!done(d)&&d.io===0&&d.wake===1&&done(step(d,"publish")),"transfer gap");
 const f=trace("admit","ready","pop","transfer","release_io","publish","dispatch","stop");assert(!done(f)&&done(step(f,"finish")),"retained callback");
 const g=trace("admit","stopped","pop","transfer","release_io","abort","stop");assert(done(g)&&g.callback===0,"aborted publish");
 const bad=[[a,"plain_ack",{...a,phase:"settled",io:0,wake:0,ioReturned:1,wakeReturned:1}],[b,"stop",{...b,phase:"settled",io:0,wake:0,ioReturned:1,wakeReturned:1}],[d,"publish",{...d,phase:"queued",published:1}],[f,"stop",{...f,phase:"settled",wake:0,wakeReturned:1}]];
 for(const [s,e,n] of bad){let rejected=false;try{check(s,e,n);}catch{rejected=true;}assert(rejected,"mutation survived");}
 return {subject:"bounded_dual_actor_nio_handoff_reference",states:seen.size,transitions,peerChecks,trace_controls:6,mutation_controls:4,backend_refinement:"NOT_PROVEN"};
}
console.log(JSON.stringify(verifyNioHandoff()));
