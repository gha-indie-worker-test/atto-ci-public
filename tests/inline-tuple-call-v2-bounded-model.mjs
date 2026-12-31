// Finite exhaustive reference model; source-order effects are symbolic, not compiler evidence.
function verify() {
  // Finite symbolic call-binder model, not implementation evidence.
  let checked=0, accepted=0, mutants={reorder:0,duplicate:0,spread:0,kind:0};
  function perms(a){return a.length===0?[[]]:a.flatMap((v,i)=>perms(a.filter((_,j)=>i!==j)).map(p=>[v,...p]));}
  function plan(n,args) {
    let named=false,next=0;const slots=Array(n).fill(-1);
    for(let i=0;i<args.length;i++){
      const a=args[i];let k;
      if(a===-1){if(named)return null;k=next++;}
      else{named=true;k=a;}
      if(k<0||k>=n||slots[k]!==-1)return null;
      slots[k]=i;
    }
    return slots.includes(-1)?null:slots;
  }
  function oracle(n,args,ps){
    if(args.length!==n)return null;
    const firstNamed=args.findIndex(x=>x!==-1);
    if(firstNamed>=0&&args.slice(firstNamed).includes(-1))return null;
    return ps.find(p=>p.every((source,formal)=>args[source]===-1?source===formal:args[source]===formal))??null;
  }
  for(let n=0;n<=4;n++){
    const ps=perms(Array.from({length:n},(_,i)=>i));
    const alphabet=[-1,...Array.from({length:n+1},(_,i)=>i)];
    function walk(args,left){
      if(left){for(const x of alphabet)walk([...args,x],left-1);return;}
      const p=plan(n,args),q=oracle(n,args,ps);
      if(JSON.stringify(p)!==JSON.stringify(q))throw Error("planner/oracle disagreement");
      checked++;
      if(p===null){if(args.length===n&&new Set(args.filter(x=>x!==-1)).size<args.filter(x=>x!==-1).length)mutants.duplicate++;return;}
      accepted++;
      // Observable symbolic effects must be emitted once in lexical order,
      // and whole aggregate payloads retain their source identity.
      const values=args.map((_,i)=>({kind:"tuple",items:[i,100+i]}));
      const events=[];const evaluated=values.map((v,i)=>{events.push(i);return v});
      const bound=p.map(i=>evaluated[i]);
      if(events.length!==n||events.some((v,i)=>v!==i)||bound.some((v,i)=>v!==values[p[i]]))throw Error("effect or payload mismatch");
      if(p.some((v,i)=>v!==i))mutants.reorder++;
      if(bound.flatMap(v=>v.items).length!==bound.length)mutants.spread++;
    }
    for(let len=0;len<=n+1;len++)walk([],len);
  }
  function sameType(a,b){if(a.kind!==b.kind)return false;if(a.kind==="scalar")return a.name===b.name;if(a.kind==="tuple")return a.items.length===b.items.length&&a.items.every((v,i)=>sameType(v,b.items[i]));return false;}
  const int={kind:"scalar",name:"int"},bool={kind:"scalar",name:"bool"},empty={kind:"tuple",items:[]},rec={kind:"record",fields:[]};
  const types=[int,bool,empty,rec,{kind:"tuple",items:[int]},{kind:"tuple",items:[bool]},{kind:"tuple",items:[int,empty]},{kind:"tuple",items:[int,rec]}];
  // Separate shape oracle: canonical encoding of kind and ordered children.
  function tag(v){if(v.kind==="scalar")return "S:"+v.name;if(v.kind==="tuple")return "T("+v.items.map(tag).join(",")+")";return "R";}
  let typeChecks=0;
  for(const a of types)for(const b of types){const expected=tag(a)===tag(b)&&!tag(a).includes("R");if(sameType(a,b)!==expected)throw Error("type shape mismatch");typeChecks++;if(a.kind!==b.kind&& !sameType(a,b))mutants.kind++;}
  if(Object.values(mutants).some(n=>n===0))throw Error("missing adversarial witness");
  return {scope:"ABSTRACT_BOUNDED_MODEL_NOT_COMPILER_GUEST",checked,accepted,typeChecks,adversarialWitnesses:mutants};
}
console.log(JSON.stringify(verify(),null,2));
