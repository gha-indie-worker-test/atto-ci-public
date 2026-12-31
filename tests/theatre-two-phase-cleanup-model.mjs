// HOST_ONLY: bounded abstract two-phase detach / callback cleanup protocol.
// Assumptions: serialized logical transitions; unique authenticated epochs;
// cleanup receipts cannot be forged. No actual callbacks, storage or runtime.
import assert from 'node:assert/strict';
const pop = n => { let c = 0; for (; n; n &= n - 1) ++c; return c; };
const bit = n => 1 << (n - 1);
function explore(epochs, capacity, mutation = 'none') {
  const start = { live: 0, next: 1, attached: 0, pending: 0, settled: 0, charged: 0 };
  const q = [{s: start, trace: []}], seen = new Set([JSON.stringify(start)]);
  const stats = {states: 0, edges: 0, joins: 0, deniedSubscriptions: 0, cleanups: 0, duplicates: 0, staleCleanups: 0};
  const invariant = s => s.charged >= 0 && s.charged <= capacity &&
    s.charged === pop(s.attached | s.pending) &&
    !(s.attached & s.pending) && !((s.attached | s.pending) & s.settled) &&
    (s.attached === 0 || (s.live !== 0 && s.attached === bit(s.live))) &&
    (!s.live || !(s.pending & bit(s.live))) &&
    !((s.attached | s.pending | s.settled) & ~((1 << (s.next - 1)) - 1));
  for (let i=0; i<q.length; i++) {
    const {s, trace} = q[i];
    const push = (t, action, cleanupEpoch=0) => {
      stats.edges++;
      const violates = !invariant(t) || (cleanupEpoch && s.live && cleanupEpoch !== s.live &&
        (s.attached & bit(s.live)) !== (t.attached & bit(s.live)));
      if (violates) return {mutation, violation: true, trace: [...trace,action], before:s, after:t};
      const k=JSON.stringify(t);
      if (!seen.has(k)) { seen.add(k); q.push({s:t,trace:[...trace,action]}); }
      return null;
    };
    let failure;
    if (!s.live && s.next <= epochs) {
      stats.joins++;
      if ((failure=push({...s,live:s.next,next:s.next+1},'join('+s.next+')'))) return failure;
    }
    if (s.live) {
      const b=bit(s.live);
      if (!s.attached) {
        if (s.charged < capacity) {
          if ((failure=push({...s,attached:b,charged:s.charged+1},'subscribe('+s.live+')'))) return failure;
        } else stats.deniedSubscriptions++;
      }
      const detached = mutation==='omit-detach' ? s.attached : 0;
      const pending = mutation==='omit-detach' ? s.pending : s.pending | s.attached;
      if ((failure=push({...s,live:0,attached:detached,pending},'leave('+s.live+')'))) return failure;
    }
    for (let e=1; e<s.next; e++) {
      const b=bit(e);
      if (s.pending & b) {
        stats.cleanups++;
        if (s.live && e!==s.live) stats.staleCleanups++;
        let t={...s,pending:s.pending&~b,settled:s.settled|b,charged:s.charged-1};
        if (mutation==='numeric-cleanup' && s.attached) {
          t={...s,attached:0,charged:s.charged-1};
        }
        if ((failure=push(t,'cleanup('+e+')',e))) return failure;
      } else if (s.settled & b) {
        stats.duplicates++;
        const t=mutation==='duplicate-release'?{...s,charged:s.charged-1}:s;
        if ((failure=push(t,'duplicate('+e+')',e))) return failure;
      } else if (s.attached & b && mutation==='premature-release') {
        if ((failure=push({...s,charged:s.charged-1},'cleanup-before-detach('+e+')',e))) return failure;
      }
    }
  }
  stats.states=seen.size;
  return {mutation,violation:false, ...stats};
}
const configurations=[];
for(let epochs=1;epochs<=6;epochs++)for(let capacity=1;capacity<=3;capacity++) {
  const r=explore(epochs,capacity);
  assert.equal(r.violation,false);
  configurations.push({epochs,capacity,...r});
}
const controls=['omit-detach','numeric-cleanup','duplicate-release','premature-release'].map(m=>explore(3,2,m));
assert.ok(controls.every(x=>x.violation));
const totals=Object.fromEntries(['states','edges','joins','deniedSubscriptions','cleanups','duplicates','staleCleanups'].map(k=>[k,configurations.reduce((a,x)=>a+x[k],0)]));
assert.deepEqual(totals,{states:5076,edges:17736,joins:1161,deniedSubscriptions:249,cleanups:5316,duplicates:8274,staleCleanups:1851});
console.log(JSON.stringify({scope:'HOST_ONLY bounded reference',configurations:configurations.length,totals,controls},null,2));
