// Source-free bounded reference model; not a runtime/compiler refinement proof.
// One actor identity, two incarnations, one queue slot, one external pin.
// Logical terminal notice and physical reclamation receipt are distinct.
import assert from 'node:assert/strict';
const initial = {epoch:1,phase:'open',attempt:0,q:null,active:null,accepted:0,settled:0,pin:null,pinSeq:0,notices:0,freed:false,scrubbed:false};
function explore(mut='none') {
  const todo=[{s:initial,trace:[]}], seen=new Set(), edges=new Map(), terminal=new Set(); let transitions=0;
  const key=s=>JSON.stringify(s);
  const failure=(s,event,n)=>{
    const outstanding=Number(n.q!==null)+Number(n.active!==null);
    if(n.accepted!==n.settled+outstanding) return 'message conservation';
    if(n.notices!==Number(n.phase==='done')) return 'logical notice exactly once';
    if(n.phase==='done'&&outstanding) return 'logical notice before handler settlement';
    if(n.freed&&(n.phase!=='done'||n.pin||!n.scrubbed)) return 'physical reclamation before quiescence/scrub';
    if(event==='restart'&&(!s.freed||!s.scrubbed||s.pin||n.epoch!==s.epoch+1)) return 'restart before physical retirement';
    if(event!=='restart'&&s.phase!=='open'&&n.accepted!==s.accepted) return 'admission after logical close';
    if(event.startsWith('release ')&&event!==`release ${s.epoch}:${s.pin}`&&s.pin!==n.pin) return 'stale lease ticket release';
    if(event.startsWith('complete ')&&event!==`complete ${s.epoch}:${s.active}`&&s.active!==n.active) return 'stale invocation ticket completion';
    return null;
  };
  for(let i=0;i<todo.length;i++){
    const {s,trace}=todo[i], k=key(s); if(seen.has(k))continue; seen.add(k); edges.set(k,[]);
    if(s.freed)terminal.add(k);
    const out=[]; const add=(e,n)=>out.push([e,n]);
    if(s.attempt<2){const yes=(s.phase==='open'||mut==='late-admit')&&s.q===null;add(yes?'send':'reject',{...s,attempt:s.attempt+1,q:yes?s.attempt:s.q,accepted:s.accepted+Number(yes)});}
    if(s.phase==='open')add('close',{...s,phase:'drain'});
    if(s.phase==='open'||s.phase==='drain')add('abort',{...s,phase:'abort',q:null,settled:s.settled+Number(s.q!==null)});
    if((s.phase==='open'||s.phase==='drain')&&s.q!==null&&s.active===null)add('dispatch',{...s,active:s.q,q:null});
    if(s.phase==='open'&&s.active!==null&&!s.pin&&s.pinSeq<2)add('pin',{...s,pin:s.pinSeq+1,pinSeq:s.pinSeq+1});
    for(let g=1;g<=s.epoch;g++)for(let id=1;id<=2;id++){
      if(s.pin&&(g<s.epoch||id<=s.pinSeq)&&((g===s.epoch&&id===s.pin)||(mut==='stale-release'&&g<s.epoch)||(mut==='same-epoch-release'&&g===s.epoch)))add(`release ${g}:${id}`,{...s,pin:null});
      const msg=id-1;
      if(s.active!==null&&(g<s.epoch||msg<=s.active)&&((g===s.epoch&&msg===s.active)||(mut==='stale-complete'&&g<s.epoch)||(mut==='same-epoch-complete'&&g===s.epoch)))add(`complete ${g}:${msg}`,{...s,active:null,settled:s.settled+1});
    }
    if((s.phase==='drain'||s.phase==='abort')&&(mut==='early-notice'||s.q===null&&s.active===null))add('notice',{...s,phase:'done',notices:s.notices+1});
    if(s.phase==='done'&&!s.freed&&(mut==='early-free'||!s.pin)){
      add('scrub failure',{...s});
      add('reclaim',{...s,freed:true,scrubbed:mut!=='skip-scrub'});
    }
    if(s.phase==='done'&&mut==='duplicate-notice')add('duplicate notice',{...s,notices:s.notices+1});
    if(s.epoch<2&&(s.freed||mut==='early-restart'&&s.phase==='done'))add('restart',{...initial,epoch:s.epoch+1});
    for(const [event,n] of out){transitions++;const why=failure(s,event,n);if(why)return {states:seen.size,transitions,failure:why,trace:[...trace,event]};edges.get(k).push(key(n));todo.push({s:n,trace:[...trace,event]});}
  }
  // Existential progress only: from each closed state there is a path to a physical receipt.
  // This assumes eventual completion/release and a successful scrub, not fairness.
  const canDrain=new Set(terminal);let changed=true;
  while(changed){changed=false;for(const [k,ns] of edges)if(!canDrain.has(k)&&ns.some(n=>canDrain.has(n))){canDrain.add(k);changed=true;}}
  let drainChecks=0;for(const k of seen){if(JSON.parse(k).phase!=='open'){drainChecks++;assert(canDrain.has(k),'closed state has no drain path');}}
  return {states:seen.size,transitions,drainChecks,failure:null};
}
const reference=explore();assert.equal(reference.failure,null);console.log(JSON.stringify({reference}));
for(const mutation of ['late-admit','early-notice','early-free','skip-scrub','duplicate-notice','early-restart','stale-release','stale-complete','same-epoch-release','same-epoch-complete']){
  const result=explore(mutation);assert.ok(result.failure,`surviving mutant: ${mutation}`);console.log(JSON.stringify({mutation,...result}));
}
