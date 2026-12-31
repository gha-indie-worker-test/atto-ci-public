// Bounded atomic external lease identity model, not native implementation proof.
function verifyLeaseIdentity(){
 const initial={generation:1,phase:"open",next:0,slots:[0,0],admitted:0,returned:0};
 const events=[["acquire",0],["acquire",1],["close"],["reclaim"],["restart"]];
 for(let i=0;i<2;i++)for(let t=1;t<=6;t++)events.push(["release",i,t]);
 const key=JSON.stringify,bit=t=>1<<(t-1);
 const assert=(v,m)=>{if(!v)throw Error(m);};
 function step(s,[e,i,t]){
  const n={...s,slots:[...s.slots]};
  if(e==="acquire"&&s.phase==="open"&&!s.slots[i]&&s.next<3){const token=(s.generation-1)*3+s.next+1;n.next++;n.slots[i]=token;n.admitted|=bit(token);}
  if(e==="release"&&s.slots[i]===t){n.slots[i]=0;n.returned|=bit(t);}
  if(e==="close"&&s.phase==="open")n.phase="closed";
  if(e==="reclaim"&&s.phase==="closed"&&s.slots.every(t=>!t))n.phase="reclaimed";
  if(e==="restart"&&s.phase==="reclaimed"&&s.generation===1){n.generation=2;n.phase="open";n.next=0;}
  return n;
 }
 function check(s,[e,i,t],n){
  const live=n.slots.reduce((m,t)=>t?m|bit(t):m,0);
  assert(n.slots[0]===0||n.slots[0]!==n.slots[1],"duplicate active identity");
  assert((live&n.returned)===0&&(live|n.returned)===n.admitted,"exact identity ledger");
  assert((n.admitted&s.admitted)===s.admitted&&(n.returned&s.returned)===s.returned,"monotone receipts");
  assert(n.slots.every(t=>!t||Math.floor((t-1)/3)+1===n.generation),"generation ownership");
  assert(n.phase!=="reclaimed"||live===0,"premature reclamation");
  if(e==="release"){
    const valid=s.slots[i]===t;
    assert(valid?n.slots[i]===0&&n.returned===(s.returned|bit(t)):key(n)===key(s),"wrong release");
    assert(n.slots[1-i]===s.slots[1-i]&&n.admitted===s.admitted&&n.phase===s.phase,"release peer mutation");
  }
  if(e==="close"||e==="reclaim"||e==="restart")assert(n.returned===s.returned&&key(n.slots)===key(s.slots),"forged physical release");
  if(e==="acquire"&&(s.phase!=="open"||s.slots[i]||s.next===3))assert(key(s)===key(n),"invalid admission");
  if(n.generation!==s.generation)assert(e==="restart"&&s.phase==="reclaimed"&&s.slots.every(t=>!t),"invalid restart");
 }
 const q=[initial],seen=new Set([key(initial)]);let transitions=0,deniedReleases=0,reclaimed=0;
 for(let k=0;k<q.length;k++){const s=q[k];if(s.phase==="reclaimed")reclaimed++;for(const e of events){const n=step(s,e);check(s,e,n);transitions++;if(e[0]==="release"&&s.slots[e[1]]!==e[2])deniedReleases++;const id=key(n);if(!seen.has(id)){seen.add(id);q.push(n);}}}
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
 const a=trace(["acquire",0],["release",0,1],["acquire",0]);assert(key(step(a,["release",0,1]))===key(a),"same generation replay");
 const b=trace(["acquire",0],["close"],["reclaim"]);assert(b.phase==="closed","close retains lease");
 const c=trace(["acquire",0],["close"],["release",0,1],["reclaim"],["restart"],["acquire",0]);assert(c.slots[0]===4&&key(step(c,["release",0,1]))===key(c),"old generation replay");
 const d=trace(["acquire",0],["acquire",1]);assert(key(step(d,["release",0,2]))===key(d),"wrong slot");
 const mutations=[[a,["release",0,1],{...a,slots:[0,0],returned:a.returned|bit(2)}],[b,["reclaim"],{...b,phase:"reclaimed"}],[d,["close"],{...d,phase:"closed",slots:[0,0],returned:d.admitted}],[c,["release",0,1],{...c,slots:[0,0],returned:c.returned|bit(4)}]];
 for(const [s,e,n] of mutations){let rejected=false;try{check(s,e,n);}catch{rejected=true;}assert(rejected,"mutation survived");}
 return {subject:"bounded_external_lease_identity_reference",states:seen.size,transitions,denied_release_transitions:deniedReleases,reclaimed_states:reclaimed,trace_controls:4,mutation_controls:4,backend_refinement:"NOT_PROVEN"};
}
console.log(JSON.stringify(verifyLeaseIdentity()));
