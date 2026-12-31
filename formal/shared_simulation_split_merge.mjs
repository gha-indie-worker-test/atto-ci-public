// Bounded sequential reference; not a production borrow checker.
function verifySplitMerge(){
  // An exclusive partition is a nonempty interval, an owning actor, and an affine ticket.
  // Bounded: 4 cells, at most 5 allocated tickets, 2 actors, one allocation generation.
  const initial={phase:"open",next:1,loans:[{lo:0,hi:4,actor:0,ticket:0}],retired:[]};
  const normalize=s=>({...s,loans:[...s.loans].sort((a,b)=>a.lo-b.lo),retired:[...s.retired].sort((a,b)=>a.ticket-b.ticket)});
  const key=s=>JSON.stringify(normalize(s));
  function successors(s,mutation){
    const edges=[];
    const add=(op,t,detail={})=>edges.push({op,t:normalize(t),detail});
    if(s.phase==="open"){
      add("close",{...s,phase:"closing"});
      for(const a of s.loans){
        const rest=s.loans.filter(x=>x.ticket!==a.ticket);
        if(s.next<5){
          add("transfer",{...s,next:s.next+1,loans:[...rest,{...a,actor:1-a.actor,ticket:s.next}],retired:[...s.retired,a]},{a});
          if(s.next<4)for(let mid=a.lo+1;mid<a.hi;mid++){
            const left={...a,hi:mid,ticket:s.next},right={...a,lo:mid,ticket:s.next+1};
            add("split",{...s,next:s.next+2,loans:[...rest,left,right,...(mutation==="retain_parent"?[a]:[])],retired:[...s.retired,a]},{a,mid});
          }
        }
      }
      if(s.next<5)for(let i=0;i<s.loans.length;i++)for(let j=i+1;j<s.loans.length;j++){
        const a=s.loans[i],b=s.loans[j];
        if(a.hi!==b.lo||(a.actor!==b.actor&&mutation!=="cross_owner"))continue;
        add("merge",{...s,next:s.next+1,loans:[...s.loans.filter(x=>x.ticket!==a.ticket&&x.ticket!==b.ticket),{lo:a.lo,hi:b.hi,actor:a.actor,ticket:s.next}],retired:[...s.retired,a,b]},{a,b});
      }
    }
    if(s.phase!=="reclaimed"){
      for(const a of s.loans)add("release",{...s,loans:s.loans.filter(x=>x.ticket!==a.ticket),retired:[...s.retired,a]},{a});
      if(mutation==="stale_release")for(const a of s.retired)for(const b of s.loans)if(a.lo===b.lo&&a.hi===b.hi)add("release",{...s,loans:s.loans.filter(x=>x.ticket!==b.ticket),retired:[...s.retired,b]},{a});
    }
    if(s.phase==="closing"&&!s.loans.length)add("reclaim",{...s,phase:"reclaimed"});
    return edges;
  }
  const coverage=loans=>[0,1,2,3].map(i=>loans.filter(l=>l.lo<=i&&i<l.hi).length);
  function error(s,e){
    const t=e.t,live=new Set(t.loans.map(a=>a.ticket));
    if(coverage(t.loans).some(n=>n>1))return "exclusive ownership overlaps";
    if(t.loans.some(a=>a.lo<0||a.hi>4||a.lo>=a.hi||a.ticket>=t.next)||live.size!==t.loans.length)return "invalid partition";
    if(t.retired.some(a=>live.has(a.ticket)))return "retired ticket still live";
    if(["split","merge","transfer"].includes(e.op)&&coverage(s.loans).join()!==coverage(t.loans).join())return "partition coverage changed";
    if(e.op==="merge"&&e.detail.a.actor!==e.detail.b.actor)return "cross-owner merge";
    if(e.op==="release"&&!s.loans.some(a=>a.ticket===e.detail.a.ticket))return "stale receipt released live region";
    if(t.phase==="reclaimed"&&t.loans.length)return "reclaimed live region";
    return null;
  }
  function explore(mutation){
    const q=[normalize(initial)],seen=new Set([key(initial)]),traces=[[]],ops=new Set();let transitions=0;
    for(let i=0;i<q.length;i++)for(const e of successors(q[i],mutation)){
      transitions++;ops.add(e.op);const why=error(q[i],e),trace=[...traces[i],e.op];
      if(why)return {states:seen.size,transitions,error:why,trace};
      const k=key(e.t);if(!seen.has(k)){seen.add(k);q.push(e.t);traces.push(trace);}
    }
    return {states:seen.size,transitions,error:null,operations:[...ops].sort()};
  }
  const normal=explore(null),mutants=Object.fromEntries(["retain_parent","cross_owner","stale_release"].map(m=>[m,explore(m)]));
  if(normal.error||!["split","merge","transfer","reclaim"].every(x=>normal.operations.includes(x))||Object.values(mutants).some(m=>!m.error))throw Error(JSON.stringify({normal,mutants}));
  return {normal,mutants};
}
console.log(JSON.stringify(verifySplitMerge()));
