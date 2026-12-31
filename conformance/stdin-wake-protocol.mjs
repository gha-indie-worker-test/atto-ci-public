// Bounded abstract single-descriptor, one-shot read continuation protocol.
// Owner-lane transitions are atomic; this is not a concrete scheduler proof.
// Stale dispatched wake tokens may arrive after cancellation. They must be ignored.
function explore(maxClaims, mutant = '') {
  const initial = {next:1, lease:0, pending:false, physical:false, wake:0,
    staged:0, source:0, eof:false, revoked:false, delivered:[], discarded:[], receipts:[], cancelled:[]};
  const key = JSON.stringify;
  const ready = s => s.staged !== 0 || s.eof;
  const invariant = s => {
    if (s.pending && !s.lease) return 'pending without lease';
    if (s.wake && (!s.pending || s.wake !== s.lease || !ready(s))) return 'invalid wake';
    if (!s.revoked && s.pending && ready(s) && s.wake !== s.lease) return 'lost wake';
    if (s.revoked && (s.lease || s.pending || s.wake || s.staged)) return 'revoked authority';
    const accounted = [...s.delivered, ...s.discarded, ...(s.staged ? [s.staged] : [])].sort();
    if (key(accounted) !== key([1,2].slice(0,s.source))) return 'record conservation';
    if (new Set(s.receipts.map(x=>x[0])).size !== s.receipts.length) return 'duplicate continuation';
    if (s.receipts.some(x=>s.cancelled.includes(x[0]))) return 'cancelled continuation resumed';
    return null;
  };
  function edges(s) {
    const out = [];
    const add = (name, update) => { const t = structuredClone(s); update(t); out.push([name,t]); };
    if (!s.revoked && !s.lease && s.next <= maxClaims)
      add('claim',t=>{t.lease=t.next++;});
    if (s.lease && !s.pending)
      add('request',t=>{t.pending=true;if (ready(t) && mutant!=='no-request-recheck')t.wake=t.lease;});
    if (s.lease) add('cancel',t=>{t.cancelled.push(t.lease);t.lease=0;t.pending=false;t.wake=0;
      if(mutant==='early-retire')t.physical=false;});
    if (!s.revoked && s.pending && !ready(s) && !s.physical)
      add('start',t=>{t.physical=true;});
    if (s.physical) add('complete',t=>{
      t.physical=false;
      if(t.revoked)return;
      if(t.source<2)t.staged=++t.source;else t.eof=true;
      if(t.pending && mutant!=='no-completion-wake')t.wake=t.lease;
    });
    if (!s.revoked) add('revoke',t=>{
      if(t.lease)t.cancelled.push(t.lease);
      t.lease=0;t.pending=false;t.wake=0;t.revoked=true;
      if(t.staged)t.discarded.push(t.staged);t.staged=0;
    });
    for(let token=1;token<s.next;token++) {
      if(token!==s.wake && mutant!=='accept-stale-wake')continue;
      if(!s.pending || !ready(s))continue;
      add('dispatch '+token,t=>{
        const record=t.staged || 'EOF';
        t.receipts.push([token,record]);if(t.staged)t.delivered.push(t.staged);
        t.staged=0;t.lease=0;t.pending=false;t.wake=0;
      });
    }
    return out;
  }
  const queue=[[initial,[]]], seen=new Set([key(initial)]);
  let transitions=0, wakeBeforeRequest=0, completionWhilePending=0, staleWakeChecks=0, lateRetire=0;
  for(let i=0;i<queue.length;i++) {
    const [s,trace]=queue[i];
    // Every issued nonmatching token is a rejected dispatch. Check that no
    // mutating transition is exposed for those tokens in the correct model.
    const es=edges(s);
    for(let id=1;id<s.next;id++)if(id!==s.wake){
      staleWakeChecks++;
      if(es.some(([n])=>n==='dispatch '+id))return {error:'stale wake accepted',trace:[...trace,'dispatch '+id]};
    }
    for(const [name,t] of es){
      transitions++;
      let error=invariant(t);
      if ((name==='cancel'||name==='revoke')&&s.physical&&!t.physical)error='early physical retirement';
      if(name==='request'&&ready(s))wakeBeforeRequest++;
      if(name==='complete'&&s.pending&&!s.revoked)completionWhilePending++;
      if(name==='complete'&&s.revoked)lateRetire++;
      if(error)return {error,trace:[...trace,name]};
      const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
    }
  }
  return {states:seen.size,transitions,wakeBeforeRequest,completionWhilePending,staleWakeChecks,lateRetire};
}
const profiles=[2,3,4].map(n=>({claims:n,...explore(n)}));
for(const p of profiles)if(p.error||!p.wakeBeforeRequest||!p.completionWhilePending||!p.staleWakeChecks||!p.lateRetire)throw Error(JSON.stringify(p));
const controls=['no-request-recheck','no-completion-wake','accept-stale-wake','early-retire'].map(mutant=>({mutant,...explore(4,mutant)}));
for(const c of controls)if(!c.error)throw Error('undetected mutation '+c.mutant);
console.log(JSON.stringify({profiles,controls,guestExecutions:0},null,2));
