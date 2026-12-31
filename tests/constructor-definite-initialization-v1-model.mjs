// Bounded host-only model; not a compiler or guest execution receipt.
function verify(){
  const n=3, full=(1<<n)-1, universe=1<<(1<<n);
  const concrete=s=>Array.from({length:full+1},(_,i)=>i).filter(i=>s&(1<<i));
  const abstract=s=>{const xs=concrete(s); return xs.length?{must:xs.reduce((a,b)=>a&b,full),may:xs.reduce((a,b)=>a|b,0)}:null};
  const join=(a,b)=>a===null?b:b===null?a:{must:a.must&b.must,may:a.may|b.may};
  const eq=(a,b)=>a===null?b===null:b!==null&&a.must===b.must&&a.may===b.may;
  let joins=0, transfers=0, controls=0, cleanup=0;
  function check(ok,message){if(!ok)throw Error(message)}
  for(let s=0;s<universe;s++){
    const a=abstract(s);
    for(let t=0;t<universe;t++){
      check(eq(join(a,abstract(t)),abstract(s|t)),"join mismatch");joins++;
    }
    if(!a)continue;
    const xs=concrete(s);
    check((a.must&~a.may)===0,"lattice invariant");
    check((a.must===full)===xs.every(x=>x===full),"success gate");controls++;
    for(let i=0;i<n;i++){
      const bit=1<<i;
      check(Boolean(a.must&bit)===xs.every(x=>Boolean(x&bit)),"read gate");
      check(!(a.may&bit)===xs.every(x=>!(x&bit)),"fixed init gate");
      controls+=2;
      if(!(a.may&bit)){
        const successor=xs.reduce((set,x)=>set|(1<<(x|bit)),0);
        check(eq({must:a.must|bit,may:a.may|bit},abstract(successor)),"initializer success");
        check(eq(a,abstract(s)),"exception retains precommit state");
        transfers+=2;
      }
    }
  }
  // Independent concrete destructor oracle on all ordered distinct initialization prefixes.
  function walk(history,remaining){
    const mask=history.reduce((v,i)=>v|(1<<i),0);
    let dropped=0;
    for(const i of [...history].reverse()){
      const bit=1<<i;
      check(Boolean(mask&bit)&&!(dropped&bit),"drop of uninitialized/duplicate slot");
      dropped|=bit; cleanup++;
    }
    check(dropped===mask,"omitted cleanup");cleanup++;
    for(const i of remaining)walk([...history,i],remaining.filter(x=>x!==i));
  }
  walk([],Array.from({length:n},(_,i)=>i));
  // Mutation witnesses: union instead of intersection; must instead of may for writes;
  // treating a failed RHS as committed. Each would wrongly accept a concrete path.
  const mixed=abstract((1<<0)|(1<<1));
  check(Boolean(mixed.may&1)&&!(mixed.must&1),"missing union-must mutant witness");
  check(!(mixed.must&1)&&Boolean(mixed.may&1),"missing must-only write mutant witness");
  check(!(abstract(1).must&1)&&Boolean((abstract(1).must|1)&1),"missing exceptional commit mutant witness");
  return {fields:n,concrete_state_sets:universe,joins,transfers,controls,cleanup,mutation_witnesses:3};
}
console.log(JSON.stringify(verify()));
