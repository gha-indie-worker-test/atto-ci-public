// Independent finite-state oracle for the complete STOP trace length spectrum.
function verifyStopTraceSpectrum(fault = '') {
  // Abstract aggregate STOP relation: no admission, one selected caller,
  // enabled atomic progress actions; no claim of runtime or wall-clock proof.
  const must=(ok,msg)=>{if(!ok)throw new Error(msg)};
  function* partitions(n,k) {
    if(k===1){yield [n];return}
    for(let x=0;x<=n;x++)for(const rest of partitions(n-x,k-1))yield [x,...rest];
  }
  const rank=([q,r,d,o,done,ret,w,p,u])=>2*q+r+d+o+w+p+u;
  const key=s=>s.join(',');
  const next=([q,r,d,o,done,ret,w,p,u])=>{
    const out=[];
    if(q&&p&&fault!=='omit-claim')out.push(['claim',[q-1,r+1,d,o,done,ret,w,p-1,u]]);
    if(q&&u&&fault!=='omit-removals')out.push(['own',[q-1,r,d+1,o,done,ret,w,p,u]]);
    if(q&&fault!=='omit-removals')out.push(['other',[q-1,r,d,o+1,done,ret,w,p,u]]);
    if(d)out.push(['settle-own',[q,r,d-1,o,done,ret+1,w,p,u]]);
    if(o&&fault!=='omit-sibling-settlement')out.push(['settle-other',[q,r,d,o-1,done,ret+1,w,p,u]]);
    if(r)out.push(['finish',[q,r-1,d,o,done+1,ret,w,p,u]]);
    if(p)out.push(['abandon',[q,r,d,o,done,ret,w,p-1,u]]);
    if(w>r+p)out.push(['exit',[q,r,d,o,done,ret,w-1,p,u]]);
    if(u&&!q&&(!d||fault==='early-return'))out.push(['return',[q,r,d,o,done,ret,w,p,0]]);
    return out;
  };
  const stats={profiles:0,states:0,edges:0,terminal:0,attainableLengths:0,maxRank:0,multiLengthStates:0},kinds=new Set();
  for(let A=0;A<=6;A++)for(let Q=1;Q<=3;Q++)for(let C=1;C<=3;C++){
    stats.profiles++;
    const states=[];
    for(const t of partitions(A,6))for(let w=0;w<=C;w++)for(let p=0;p<=w;p++)for(let u=0;u<=1;u++){
      if(t[0]<=Q&&t[1]+p<=w&&(u||(!t[0]&&!t[2])))states.push([...t,w,p,u]);
    }
    // Compute all terminal path lengths without using the proposed formula.
    states.sort((a,b)=>rank(a)-rank(b));
    const spectrum=new Map();
    for(const s of states){
      const R=rank(s), edges=next(s), lengths=new Set();
      stats.states++;stats.edges+=edges.length;stats.maxRank=Math.max(stats.maxRank,R);
      if(!edges.length){
        must(R===0,'nonterminal deadlock');
        lengths.add(0);stats.terminal++;
      }
      for(const [kind,t] of edges){
        kinds.add(kind);
        must(rank(t)<R,'rank does not decrease');
        const child=spectrum.get(key(t));
        must(child!==undefined,'transition escapes invariant universe');
        for(const l of child)lengths.add(l+1);
      }
      const min=R-Math.min(s[0],s[7]);
      must(lengths.size===R-min+1&&[...lengths].every(l=>l>=min&&l<=R),'trace spectrum differs from theorem');
      stats.attainableLengths+=lengths.size;
      if(lengths.size>1)stats.multiLengthStates++;
      spectrum.set(key(s),lengths);
    }
  }
  must(kinds.size===9,'transition coverage');
  return stats;
}
const result=verifyStopTraceSpectrum();
const expected={"profiles":63,"states":37716,"edges":127231,"terminal":252,"attainableLengths":45386,"maxRank":16,"multiLengthStates":6850};
if(JSON.stringify(result)!==JSON.stringify(expected))throw new Error('unexpected census');
console.log(JSON.stringify(result));
for(const [fault,reason] of Object.entries({"omit-claim":"trace spectrum differs from theorem","omit-removals":"nonterminal deadlock","omit-sibling-settlement":"nonterminal deadlock","early-return":"transition escapes invariant universe"})) {
  let observed;try{verifyStopTraceSpectrum(fault)}catch(e){observed=e.message}
  if(observed!==reason)throw new Error('negative control failed: '+fault+' '+observed);
  console.log('REJECTED '+fault+': '+observed);
}
console.log('STOP_TRACE_SPECTRUM_PASS ABSTRACT_ONLY');
