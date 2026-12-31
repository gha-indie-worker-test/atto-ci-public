function verifyNamespaceReuse() {
  // Candidate only: stable issuer slots retain sequence high-water across
  // incarnations. No changes to current namespaced-ticket v1 semantics.
  const N=2, S=3;
  const start={slots:Array.from({length:N},()=>({phase:0,high:0,live:0,backing:0,charge:0,holder:0})),seen:0};
  const key=x=>JSON.stringify(x);
  function eligible(a,n,ticket,mutant) {
    return !!a.live && !a.backing && (mutant==="ignore-namespace" || ticket.n===n) && ticket.s===a.live;
  }
  function edges(st,mutant,stats){
    const out=[];
    for(let n=0;n<N;n++){
      const a=st.slots[n];
      const put=(op,edit)=>{const t=JSON.parse(key(st));edit(t,t.slots[n]);out.push([`${op}:${n}`,t]);};
      if(a.phase===0&&a.high<S)put("open",(_,b)=>{b.phase=1;if(mutant==="reset-high-water")b.high=0;});
      if(a.phase===1&&!a.live&&a.high<S)put("reserve",(t,b)=>{b.high++;b.live=b.high;b.backing=1;b.charge=1;const bit=1<<(n*S+b.high-1);if(t.seen&bit)throw Error("duplicate ticket");t.seen|=bit;});
      if(a.phase===1&&a.live&&a.backing&&!a.holder)put("borrow",(_,b)=>{b.holder=1;});
      if(a.holder)put("release-holder",(_,b)=>{b.holder=0;});
      if(a.phase===1)put("retire",(_,b)=>{b.phase=2;if(mutant==="early-refund")b.charge=0;});
      if(a.phase===2&&a.live&&a.backing&&(!a.holder||mutant==="release-with-holder"))put("physical-release",(_,b)=>{b.backing=0;});
      for(let owner=0;owner<N;owner++)for(let s=0;s<=S+1;s++){
        const ticket={n:owner,s};
        const expected=owner===n && s>0 && s===a.live && a.phase===2 && !a.backing && !a.holder && !!(st.seen&(1<<(n*S+s-1)));
        const actual=eligible(a,n,ticket,mutant);
        if(actual!==expected)throw Error("settlement authority mismatch");
        if(actual){stats.accepted++;put("settle",(_,b)=>{b.live=0;b.charge=0;});}
        else stats.denied++;
      }
      if(a.phase===2&&(!a.live||mutant==="early-reopen"))put("close",(_,b)=>{b.phase=0;});
    }
    return out;
  }
  function check(mutant){
    const queue=[start], visited=new Set([key(start)]);let transitions=0,exhausted=0,emptyWithHistory=0;
    const stats={accepted:0,denied:0};
    for(let i=0;i<queue.length;i++){
      const st=queue[i];
      for(let n=0;n<N;n++){
        const a=st.slots[n];
        if(a.high<0||a.high>S||a.live>a.high||a.charge!==Number(!!a.live)||a.backing>Number(!!a.live)||(!a.phase&&a.live)||a.holder>a.backing)throw Error("lifecycle invariant");
        if(!a.phase&&a.high>0)emptyWithHistory++;
        if(!a.phase&&a.high===S)exhausted++;
      }
      for(const [op,t] of edges(st,mutant,stats)){
        transitions++;
        if(op.startsWith("open")&&t.slots.some((a,n)=>a.high<st.slots[n].high))throw Error("high-water decreased");
        const k=key(t);if(!visited.has(k)){visited.add(k);queue.push(t);}
      }
    }
    if(!stats.accepted||!stats.denied||!emptyWithHistory||!exhausted)throw Error("vacuous controls");
    return {states:queue.length,transitions,...stats,emptyWithHistory,exhausted};
  }
  const correct=check("");
  const mutations={};for(const m of ["reset-high-water","early-refund","early-reopen","release-with-holder","ignore-namespace"]){try{check(m);throw Error("SURVIVED");}catch(e){if(e.message==="SURVIVED")throw e;mutations[m]=e.message;}}
  const namespaces=(1n<<24n)-1n,seq=(1n<<40n)-2n;
  if(namespaces*seq!==18446742974164369410n)throw Error("capacity arithmetic mismatch");
  return {correct,mutations,namespaces:String(namespaces),seq:String(seq),total:String(namespaces*seq)};
}
console.log(JSON.stringify(verifyNamespaceReuse()));
