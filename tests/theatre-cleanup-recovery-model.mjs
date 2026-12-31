import assert from 'node:assert/strict';
// One retired subscription, one replacement subscription, up to N attempts.
// External truth is modeled independently of receipts. Authenticated host
// evidence is assumed truthful; no durable journal or network is modeled.
function explore(maxAttempts, capacity, mutant='none') {
  const initial={phase:'pending',attempt:0,applied:0,charged:1,replacement:0};
  const q=[{s:initial,trace:[]}], seen=new Set([JSON.stringify(initial)]);
  let edges=0, denied=0, accepted=0;
  const invariant=s=>s.applied<=1 && s.charged>=0 && s.charged+s.replacement<=capacity &&
    s.charged===(s.phase==='settled'?0:1) && (s.phase!=='settled'||s.applied===1) &&
    (s.phase!=='pending'||s.applied===0);
  for(let i=0;i<q.length;i++) {
    const {s,trace}=q[i];
    function push(t,label) {
      edges++;
      if(!invariant(t))return {violation:true,trace:[...trace,label],state:t};
      const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,label]});}return null;
    }
    let bad;
    if(!s.replacement&&s.charged<capacity)if((bad=push({...s,replacement:1},'subscribe replacement')))return bad;
    if(s.phase==='pending'&&s.attempt<maxAttempts)if((bad=push({...s,phase:'running',attempt:s.attempt+1},'claim')))return bad;
    if(s.phase==='running') {
      for(const [applied,phase,label] of [[0,'quarantined','throw before'],[1,'quarantined','throw after'],[1,'settled','success']])
        if((bad=push({...s,phase,applied:s.applied+applied,charged:phase==='settled'?0:s.charged},label)))return bad;
    }
    if(mutant==='automatic-retry'&&s.phase==='quarantined'&&s.attempt<maxAttempts)
      if((bad=push({...s,phase:'running',attempt:s.attempt+1},'retry without proof')))return bad;
    // Explore each receipt identity, including stale/foreign/future evidence,
    // both verdicts and authenticated versus unauthenticated origin.
    for(let a=0;a<=maxAttempts+1;a++)for(const auth of [false,true])for(const verdict of [0,1]) {
      const phaseOK=s.phase==='quarantined'||(mutant==='duplicate-release'&&s.phase==='settled');
      const exact=a===s.attempt || mutant==='stale-attempt';
      // A stale receipt can truthfully report NOT_APPLIED for a prior attempt.
      const evidenceTruth=a<s.attempt?0:s.applied;
      const authorized=auth||mutant==='foreign-authority';
      const truthful=auth ? a>=1 && a<=s.attempt && verdict===evidenceTruth : true;
      if(!phaseOK||!exact||!authorized||(!truthful&&mutant!=='unverified-verdict')){denied++;continue;}
      accepted++;
      const t={...s,phase:verdict?'settled':'pending',charged:s.charged-verdict};
      if((bad=push(t,`reconcile attempt=${a} auth=${auth} verdict=${verdict}`)))return bad;
    }
  }
  return {violation:false,states:seen.size,edges,denied,accepted};
}
const configs=[];for(let n=1;n<=6;n++)for(let c=1;c<=2;c++){const r=explore(n,c);assert.equal(r.violation,false);configs.push({n,c,...r});}
const controls=['automatic-retry','duplicate-release','stale-attempt','foreign-authority','unverified-verdict'].map(m=>({mutation:m,...explore(3,2,m)}));assert.ok(controls.every(x=>x.violation));
const totals=Object.fromEntries(['states','edges','denied','accepted'].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
console.log(JSON.stringify({scope:'HOST_ONLY bounded reference; truthful authenticated host evidence assumed',configs:configs.length,totals,controls},null,2));
