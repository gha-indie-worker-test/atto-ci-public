// Sequential bounded reference, assumes authentic unforgeable handles and one physical slot.
function verifyIdentity() {
  // Fixed physical slot, two domains, two generations, two independently
  // issued tickets per generation. Handles are abstract authentic identities.
  const initial={generation:0,domain:0,phase:"open",next:0,loans:[]};
  const limit=2;
  const key=h=>JSON.stringify(h);
  const issued=[];
  for(let g=0;g<2;g++)for(let d=0;d<2;d++)for(let t=0;t<limit;t++)issued.push([g,d,t]);
  const isLive=(s,h)=>s.loans.some(l=>key(l)===key(h));
  function explore(mutant){
    const q=[initial],traces=[[]],seen=new Set([key(initial)]);let edges=0,reopens=0;
    for(let n=0;n<q.length;n++){
      const s=q[n], out=[];
      const emit=(action,t,h)=>out.push({action,t,h});
      if(s.phase==="open"&&s.next<limit)emit("grant",{...s,next:s.next+1,loans:[...s.loans,[s.generation,s.domain,s.next]]});
      if(s.phase==="open")emit("close",{...s,phase:"closing"});
      for(const h of issued){
        const matching=s.loans.find(l=>mutant==="omit_generation"?l[1]===h[1]&&l[2]===h[2]:mutant==="omit_domain"?l[0]===h[0]&&l[2]===h[2]:key(l)===key(h));
        if(matching)emit("release",{...s,loans:s.loans.filter(l=>key(l)!==key(matching))},h);
      }
      if(s.phase==="closing"&&s.loans.length===0)emit("retire",{...s,phase:"retired"});
      if(s.phase==="retired"&&s.generation===0)for(let d=0;d<2;d++)emit("reuse",{generation:1,domain:d,phase:"open",next:0,loans:[]});
      for(const {action,t,h} of out){
        edges++;const trace=[...traces[n],{action,h,state:s}];
        if(action==="release"&&!isLive(s,h))return {states:seen.size,edges,error:"release of nonmatching identity",trace};
        if(action==="reuse"){reopens++;if(s.loans.length||t.generation<=s.generation)return {error:"reuse before drainage"};}
        if(t.phase==="retired"&&t.loans.length)return {error:"retire with live loans"};
        if(t.loans.some(l=>l[0]!==t.generation||l[1]!==t.domain||l[2]>=t.next))return {error:"identity conservation"};
        if(!seen.has(key(t))){seen.add(key(t));q.push(t);traces.push(trace);}
      }
    }
    return {states:seen.size,edges,reopens,error:null};
  }
  const normal=explore(null),mutants=Object.fromEntries(["omit_generation","omit_domain"].map(m=>[m,explore(m)]));
  if(normal.error||!normal.reopens||Object.values(mutants).some(m=>!m.error))throw Error("nonvacuity or invariant failure");
  return {normal,mutants};
}
console.log(JSON.stringify(verifyIdentity()));
