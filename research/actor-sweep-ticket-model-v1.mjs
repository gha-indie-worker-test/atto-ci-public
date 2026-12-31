// Bounded host model: delayed sweep tickets, slot incarnation and carrier leases.
import assert from 'node:assert/strict';
const initial = { g:0, live:false, root:false, pin:false, lease:1, ticket:null };
function* steps(s, mutant) {
  if (!s.live && s.g < 2) yield ['allocate', {...s,g:s.g+1,live:true,root:true,pin:false}];
  if (s.lease < 3) yield ['handoff', {...s,lease:s.lease+1}];
  if (s.live && s.root) yield ['drop', {...s,root:false}];
  // Abstract authenticated native handle; no raw locator resurrection.
  if (s.live && !s.pin) yield ['pin', {...s,pin:true}];
  if (s.pin) yield ['unpin', {...s,pin:false}];
  if (s.live && !s.root && !s.pin && !s.ticket)
    yield ['prepare', {...s,ticket:{g:s.g,lease:s.lease}}];
  if (s.ticket) {
    const t=s.ticket;
    const accept=s.live && !s.root && (mutant==='ignore_pin'||!s.pin) &&
      (mutant==='ignore_generation'||t.g===s.g) && (mutant==='ignore_lease'||t.lease===s.lease);
    if(accept) yield ['commit', {...s,live:false,ticket:null}];
    else yield ['reject', {...s,ticket:null}];
    // Alternative authorized retirement leaves a delayed ticket in flight.
    if(s.live && !s.root && !s.pin) yield ['other_retire', {...s,live:false}];
  }
}
function explore(mutant='') {
  const q=[[initial,[]]], seen=new Set([JSON.stringify(initial)]);
  let transitions=0, commits=0, rejects=0;
  for(let i=0;i<q.length;i++) {
    const [s,trace]=q[i];
    for(const [op,t] of steps(s,mutant)) {
      transitions++;
      if(op==='commit') {
        commits++;
        if(!s.live||s.root||s.pin||s.g!==s.ticket.g||s.lease!==s.ticket.lease)
          return {mutant,rejected:true,trace:[...trace,op]};
      }
      if(op==='reject') rejects++;
      assert.ok(t.live||(!t.root&&!t.pin));
      const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push([t,[...trace,op]]);}
    }
  }
  return {mutant,rejected:false,states:seen.size,transitions,commits,rejects};
}
const good=explore();assert.equal(good.rejected,false);assert.ok(good.commits&&good.rejects);
const mutants=['ignore_pin','ignore_generation','ignore_lease'].map(explore);
for(const m of mutants)assert.equal(m.rejected,true);
console.log(JSON.stringify({status:'HOST_MODEL_ONLY',good,mutants}));
