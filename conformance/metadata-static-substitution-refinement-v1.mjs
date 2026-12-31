// Bounded semantic refinement of pure static metadata substitution.
// Model only: signed 8-bit arithmetic to exhaust representative boundary
// values; up to 3 ordinary arguments, two metadata fields, closed defaults.
// No parser, variadics, receiver, runtime captures, or production ABI proof.
function verify() {
  const ints=[-128,-1,1,127], actuals=[...ints,'trap'];
  const defaults=[-1,1];
  const exprs=n=>{
    const leaves=[['meta',0],['meta',1],['lit',1],...Array.from({length:n},(_,i)=>['arg',i])];
    return [...leaves,...['+','-','*'].flatMap(op=>leaves.flatMap(a=>leaves.map(b=>[op,a,b])))];
  };
  const bindings=[[]];
  for(let i=0;i<2;i++)for(const x of ints)bindings.push([[i,x]]);
  for(const x of ints)for(const y of ints)bindings.push([[0,x],[1,y]],[[1,y],[0,x]]);
  function oracle(required,bind,args,body){
    const ctx=new Map(bind),trace=[];
    for(let i=0;i<2;i++)if(!ctx.has(i)){
      if(required&(1<<i))return ['missing',trace];
      ctx.set(i,defaults[i]);
    }
    const frame=new Map();
    for(let i=0;i<args.length;i++){trace.push(i);if(args[i]==='trap')return ['arg-trap',trace];frame.set(i,args[i]);}
    function evalTree(e){
      if(e[0]==='meta')return ctx.get(e[1]);
      if(e[0]==='arg')return frame.get(e[1]);
      if(e[0]==='lit')return e[1];
      const l=evalTree(e[1]),r=evalTree(e[2]);
      if(l==='body-trap'||r==='body-trap')return 'body-trap';
      const a=BigInt(l),b=BigInt(r);
      const z=e[0]==='+'?a+b:e[0]==='-'?a-b:a*b;
      return z< -128n||z>127n?'body-trap':Number(z);
    }
    return [evalTree(body),trace];
  }
  function compiled(required,bind,args,body,mut=''){
    const values=Array(2).fill(undefined),trace=[];
    for(const [i,v] of bind)values[i]=v;
    for(let i=0;i<2;i++)if(values[i]===undefined){
      if(required&(1<<i))return ['missing',trace];
      values[i]=defaults[mut==='wrong-default'?1-i:i];
    }
    const frame=[];
    for(let i=0;i<args.length;i++){
      trace.push(i);
      if(args[i]==='trap'&&mut!=='skip-arg-trap')return ['arg-trap',trace];
      frame.push(args[i]==='trap'?0:args[i]);
    }
    if(mut==='reverse-args')frame.reverse();
    if(mut==='metadata-as-arg')frame.unshift(...values);
    function lower(e){
      if(e[0]==='meta')return ['lit',values[e[1]]];
      if(e[0]==='arg'||e[0]==='lit')return e;
      return [e[0],lower(e[1]),lower(e[2])];
    }
    function run(e){
      if(e[0]==='arg')return frame[e[1]];
      if(e[0]==='lit')return e[1];
      const a=run(e[1]);if(a==='body-trap')return a;
      const b=run(e[2]);if(b==='body-trap')return b;
      const z=e[0]==='+'?a+b:e[0]==='-'?a-b:a*b;
      if(mut==='unchecked')return z;
      return z< -128||z>127?'body-trap':z;
    }
    return [run(lower(body)),trace];
  }
  const mutants=['wrong-default','skip-arg-trap','reverse-args','metadata-as-arg','unchecked'],killed=new Set();
  const key=v=>JSON.stringify(v);
  let cases=0,missing=0,argTraps=0,bodyTraps=0,success=0;
  function check(args,n){
    for(let required=0;required<4;required++)for(const bind of bindings)for(const body of exprs(n)){
      const want=oracle(required,bind,args,body);
      if(key(compiled(required,bind,args,body))!==key(want))throw Error('refinement mismatch '+key({required,bind,args,body}));
      cases++;
      if(want[0]==='missing')missing++;else if(want[0]==='arg-trap')argTraps++;else if(want[0]==='body-trap')bodyTraps++;else success++;
      for(const m of mutants)if(!killed.has(m)&&key(compiled(required,bind,args,body,m))!==key(want))killed.add(m);
    }
  }
  function enumerate(args,n){if(args.length===n){check(args,n);return;}for(const a of actuals)enumerate([...args,a],n);}
  for(let n=0;n<=3;n++)enumerate([],n);
  if(killed.size!==mutants.length||cases!==missing+argTraps+bodyTraps+success)throw Error('incomplete');
  return {cases,missing,argTraps,bodyTraps,success,mutantsRejected:killed.size};
}
console.log(JSON.stringify(verify()));
