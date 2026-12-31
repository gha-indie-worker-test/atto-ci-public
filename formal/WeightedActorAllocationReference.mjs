// Abstract sequential weighted budget reference; not implementation refinement.
function verify() {
  const MAX=(1n<<63n)-1n;
  const validWord=x=>x>=0n&&x<=MAX;
  const guard=(used,cap,w)=>validWord(used)&&validWord(cap)&&validWord(w)&&used<=cap&&w<=cap-used;
  const oracleGuard=(used,cap,w)=>validWord(used)&&validWord(cap)&&validWord(w)&&used<=cap&&used+w<=cap;
  const values=[-1n,0n,1n,2n,MAX/2n,MAX-2n,MAX-1n,MAX,MAX+1n];
  let wordCases=0,wrapWitnesses=0;
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  for(const u of values)for(const c of values)for(const w of values){
    const expected=oracleGuard(u,c,w);
    assert(guard(u,c,w)===expected,"word guard");
    if(validWord(u)&&validWord(c)&&validWord(w)&&u<=c&&((BigInt.asIntN(64,u+w)<=c)!==expected))wrapWitnesses++;
    wordCases++;
  }
  const total=s=>s.h[0]+s.m[0]+s.h[1]+s.m[1]+s.shared;
  const inv=(s,ac,gc)=>s.shared>=0&&total(s)<=gc&&s.live.every((live,i)=>s.h[i]>=0&&s.m[i]>=0&&s.h[i]+s.m[i]<=ac&& (live||s.h[i]+s.m[i]===0));
  const clone=s=>({live:s.live.slice(),h:s.h.slice(),m:s.m.slice(),shared:s.shared});
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const ops=[];
  for(let i=0;i<2;i++){for(const f of ["h","m"])for(let w=1;w<=5;w++)for(const d of [-1,1])ops.push({i,f,w,d});ops.push({i,f:"retire",w:0,d:0});}
  for(let w=1;w<=5;w++)for(const d of [-1,1])ops.push({i:-1,f:"shared",w,d});
  function proposed(s,o,ac,gc,mutant=""){
    const n=clone(s),{i,f,w,d}=o;
    let ok;
    if(i===-1){ok=d===1?w<=gc-total(s):w<=s.shared;if(ok)n.shared+=d*w;}
    else if(f==="retire"){ok=s.live[i];if(ok){n.live[i]=false;n.h[i]=0;n.m[i]=0;if(mutant==="peerRetire")n.h[1-i]=0;}}
    else {ok=s.live[i]&&(d===1?(w<=gc-total(s)&&(mutant==="splitCap"?w<=ac-s[f][i]:w<=ac-s.h[i]-s.m[i])):w<=s[f][i]);if(ok)n[f][i]+=d*(mutant==="unitCharge"&&d===1?1:w);}
    if(!ok&&mutant==="partialReject"&&i>=0&&f!=="retire"&&d===1)n[f][i]++;
    return {ok,n};
  }
  function oracle(s,o,ac,gc){
    const n=clone(s),{i,f,w,d}=o;
    if(i<0)n.shared+=d*w;
    else if(!s.live[i])return {ok:false,n:clone(s)};
    else if(f==="retire"){n.live[i]=false;n.h[i]=0;n.m[i]=0;}
    else n[f][i]+=d*w;
    return inv(n,ac,gc)?{ok:true,n}:{ok:false,n:clone(s)};
  }
  let states=0,edges=0,denied=0,retirements=0;
  const mutants={splitCap:0,unitCharge:0,peerRetire:0,partialReject:0};
  for(let ac=0;ac<=4;ac++)for(let gc=0;gc<=6;gc++)
    for(let h0=0;h0<=ac;h0++)for(let m0=0;m0<=ac-h0;m0++)
    for(let h1=0;h1<=ac;h1++)for(let m1=0;m1<=ac-h1;m1++)
    for(let shared=0;shared<=gc;shared++)for(let l=0;l<4;l++){
      const s={live:[!!(l&1),!!(l&2)],h:[h0,h1],m:[m0,m1],shared};
      if(!inv(s,ac,gc))continue;states++;
      for(const o of ops){
        const a=proposed(s,o,ac,gc),b=oracle(s,o,ac,gc);
        assert(a.ok===b.ok&&eq(a.n,b.n),"weighted oracle");
        assert(inv(a.n,ac,gc),"invariant");
        if(!a.ok){denied++;assert(eq(a.n,s),"rejection atomicity");}
        if(a.ok&&o.f==="retire")retirements++;
        const expectedDelta=!a.ok?0:o.f==="retire"?-s.h[o.i]-s.m[o.i]:o.d*o.w;
        assert(total(a.n)-total(s)===expectedDelta,"conservation");
        if(o.i>=0){const j=1-o.i;assert(a.n.h[j]===s.h[j]&&a.n.m[j]===s.m[j]&&a.n.live[j]===s.live[j]&&a.n.shared===s.shared,"peer frame");}
        else assert(eq(a.n.h,s.h)&&eq(a.n.m,s.m)&&eq(a.n.live,s.live),"shared frame");
        for(const k of Object.keys(mutants)){const m=proposed(s,o,ac,gc,k);if(m.ok!==b.ok||!eq(m.n,b.n))mutants[k]++;}
        edges++;
      }
    }
  assert(wrapWitnesses>0&&Object.values(mutants).every(n=>n>0),"mutation coverage");
  return {wordCases,wrapWitnesses,states,edges,denied,retirements,mutants};
}
console.log(JSON.stringify(verify()));
