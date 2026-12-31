// Source-free single-slot lattice and loop fixed-point checks. Not production CFG evidence.
function verifyFlow() {
 const U=1,L=2,M=4, states=[U,L,M], masks=[1,2,3,4,5,6,7];
 const members=m=>states.filter(s=>m&s);
 const join=(a,b)=>a|b;
 const readable=m=>m===L;
 const map=(m,f)=>members(m).reduce((a,s)=>a|f(s),0);
 const move=s=>s===L?M:s;
 let joins=0,transfers=0,laws=0;
 for(const a of masks)for(const b of masks){
   const j=join(a,b);
   const concrete=[...new Set([...members(a),...members(b)])].sort();
   if(JSON.stringify(members(j).sort())!==JSON.stringify(concrete))throw Error("join");
   if(readable(j)!==concrete.every(x=>x===L))throw Error("read");
   joins++;
   for(const f of [move,()=>L,s=>s]){
     if(map(j,f)!==join(map(a,f),map(b,f)))throw Error("transfer distribution");
     transfers++;
   }
   for(const c of masks){
     if(join(a,join(b,c))!==join(join(a,b),c))throw Error("association");
     if(join(a,b)!==join(b,a)||join(a,a)!==a)throw Error("join law");
     laws++;
   }
 }
 // Loop header includes zero trips; a conditional move may leave the slot moved.
 function closure(seed,f){let current=seed,iterations=0;while(true){const next=join(seed,f(current));iterations++;if(next===current)return {mask:next,iterations};if((next&current)!==current||iterations>3)throw Error("nonmonotone");current=next;}}
 const moved=closure(L,m=>map(m,move));
 const restored=closure(L,m=>map(map(m,move),()=>L));
 if(readable(moved.mask)||!readable(restored.mask))throw Error("loop admission");
 const mutations=[
   {name:'union_to_intersection',detected:join(L,M)!==(L&M)},
   {name:'may_live_as_must_live',detected:Boolean((L|M)&L)&&!readable(L|M)},
   {name:'forget_zero_trip',detected:map(L,move)!==moved.mask},
   {name:'reinit_leaves_moved',detected:map(M,()=>L)!==M}
 ];
 if(mutations.some(x=>!x.detected))throw Error("mutation");
 return {joins,transfers,laws,loopWithMove:moved,loopWithReinitialization:restored,mutations,scope:"single-slot finite abstract domain; move maps already-invalid inputs to themselves for analysis only, not source admission; no CFG or alias refinement"};
}
console.log(JSON.stringify(verifyFlow(),null,2));
