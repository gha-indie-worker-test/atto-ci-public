// Equal-sized, equally aligned capture cells on one sequential trace.
// Lifetimes are half-open and include initialization, every alias use and drop.
// Drop completion precedes new initialization at a shared endpoint.
// Greedy in nondecreasing start order chooses any retired slot, or allocates
// a new slot only when every existing slot is occupied at that start. Therefore
// every new slot witnesses that many simultaneous live cells; the lower bound
// is peak overlap and the greedy assignment attains it. Induction on sorted
// starts proves noninterference. This is not CFG liveness extraction, variable
// layout, asynchronous lifetime, recursive activation or physical stack proof.
function verifyIntervalSlots(){
  // Lifetimes [start,end) include initialization, all uses and destruction.
  // At equal boundaries previous drop must complete before new initialization.
  // Equal-width, equally aligned cells; one sequential control-flow trace.
  const intervals=[];
  for(let s=0;s<5;s++)for(let e=s+1;e<=5;e++)intervals.push([s,e]);
  const overlap=(a,b)=>Math.max(a[0],b[0])<Math.min(a[1],b[1]);
  function assign(input,mut=0){
    const order=input.map(([start,end],id)=>({start,end,id})).sort((a,b)=>a.start-b.start||a.id-b.id);
    if(mut===3)order.reverse();
    const slots=[],map=[];
    for(const x of order){
      let k=slots.findIndex(end=>mut===1?end<=x.start+1:mut===2?end<x.start:end<=x.start);
      if(k<0)k=slots.length;
      slots[k]=x.end;map[x.id]=k;
    }
    return {map,count:slots.length};
  }
  function oracle(input,result){
    let max=0;
    for(let t=0;t<5;t++)max=Math.max(max,input.filter(([s,e])=>s<=t&&t<e).length);
    const noninterference=input.every((a,i)=>input.every((b,j)=>i===j||!overlap(a,b)||result.map[i]!==result.map[j]));
    return {max,noninterference};
  }
  let cases=0,placements=0,peak=[0,0,0,0,0],mutants=[0,0,0],witnesses=[null,null,null];
  for(let n=0;n<=4;n++)for(let code=0;code<intervals.length**n;code++){
    const input=Array.from({length:n},(_,i)=>intervals[Math.floor(code/intervals.length**i)%intervals.length]);
    const a=assign(input),r=oracle(input,a);
    if(!r.noninterference||a.count!==r.max)throw Error(JSON.stringify({input,a,r}));
    cases++;placements+=n;peak[a.count]++;
    for(let m=1;m<=3;m++){
      const bad=assign(input,m),want=oracle(input,bad);
      if(!want.noninterference||bad.count!==want.max){mutants[m-1]++;witnesses[m-1]??={input,bad,want};}
    }
  }
  if(cases!==54241||mutants.some(x=>x===0))throw Error(JSON.stringify({cases,mutants}));
  return {cases,placements,peak,mutants,witnesses};
}
console.log(JSON.stringify(verifyIntervalSlots()));
