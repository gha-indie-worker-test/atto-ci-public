// Finite model of first-order type terms; not the Atto type checker.
function checkInferenceSoundness(){
 const assert=(b,m)=>{if(!b)throw Error(m)}, eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const V=n=>({v:n}), T=(tag,...args)=>({tag,args});
 const vars=["X","Y"], base=["int","bool","Unit","Record0","Tuple0","Nominal:A","Nominal:B"].map(x=>T(x));
 const unary=["Option","Array","List","Vector"], binary=["Result","Tuple","Map"];
 function apply(t,s,seen=new Set()){
  if("v" in t){if(!s.has(t.v))return t;assert(!seen.has(t.v),"cyclic substitution");return apply(s.get(t.v),s,new Set([...seen,t.v]));}
  return T(t.tag,...t.args.map(a=>apply(a,s,seen)));
 }
 function occurs(n,t){return "v" in t?t.v===n:t.args.some(x=>occurs(n,x))}
 function unify(equations){
  const s=new Map(), todo=equations.slice();
  while(todo.length){
   let [a,b]=todo.pop();a=apply(a,s);b=apply(b,s);
   if(eq(a,b))continue;
   if("v" in b&&!("v" in a))[a,b]=[b,a];
   if("v" in a){if(occurs(a.v,b))return null;s.set(a.v,b);continue;}
   if(a.tag!==b.tag||a.args.length!==b.args.length)return null;
   todo.push(...a.args.map((x,i)=>[x,b.args[i]]));
  }
  return s;
 }
 // Independent oracle: match a pattern against a fully ground term, collecting
 // repeated-variable constraints. It never calls unify or apply.
 function oracle(p,g,bindings){
  if("v" in p){if(bindings.has(p.v))return eq(bindings.get(p.v),g);bindings.set(p.v,g);return true;}
  return p.tag===g.tag&&p.args.length===g.args.length&&p.args.every((a,i)=>oracle(a,g.args[i],bindings));
 }
 const atoms=[...base,...vars.map(V)];
 const patterns=[...atoms,...unary.flatMap(k=>atoms.map(a=>T(k,a))),...binary.flatMap(k=>atoms.flatMap(a=>atoms.map(b=>T(k,a,b))))];
 const grounds=[...base,...unary.flatMap(k=>base.map(a=>T(k,a))),...binary.flatMap(k=>base.flatMap(a=>base.map(b=>T(k,a,b))))];
 let groundCases=0,accepted=0,rejected=0,paired=0,graphCases=0,cyclic=0;
 for(const p of patterns)for(const g of grounds){
  const expected=oracle(p,g,new Map()), s=unify([[p,g]]);
  assert((s!==null)===expected,"unification admission mismatch");
  if(s){assert(eq(apply(p,s),g),"ground type preservation");accepted++;}else rejected++;
  groundCases++;
 }
 // Constrained nested ADT: repeated inferred payload must be same in both slots.
 for(const a of grounds)for(const b of grounds){
  const p=T("Result",T("Option",V("X")),V("X")), g=T("Result",T("Option",a),b);
  const s=unify([[p,g]]);assert((s!==null)===eq(a,b),"repeated nested variable");
  if(s)assert(eq(apply(p,s),g),"nested identity");
  paired++;
 }
 assert(unify([[V("X"),T("Option",V("X"))]])===null,"direct occurs check");
 assert(unify([[V("X"),V("Y")],[V("Y"),T("List",V("X"))]])===null,"indirect occurs check");
 assert(unify([[T("Nominal:A"),T("Nominal:B")]])===null,"distinct nominal identity");
 assert(unify([[T("Array",T("int")),T("List",T("int"))]])===null,"collection identity");
 // Four declaration dependency nodes, all 2^16 possible directed graphs.
 // Compare DFS tri-color cycle detection with independent Kahn elimination.
 for(let bits=0;bits<65536;bits++){
  const edges=Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>j).filter(j=>bits&(1<<(4*i+j))));
  const color=[0,0,0,0];function visit(i){if(color[i]===1)return false;if(color[i]===2)return true;color[i]=1;for(const j of edges[i])if(!visit(j))return false;color[i]=2;return true;}
  const dfs=[0,1,2,3].every(visit);
  const degree=[0,0,0,0];for(const es of edges)for(const j of es)degree[j]++;
  const queue=[0,1,2,3].filter(i=>degree[i]===0);let count=0;while(queue.length){const i=queue.pop();count++;for(const j of edges[i])if(--degree[j]===0)queue.push(j);}
  assert(dfs===(count===4),"inference dependency cycle disagreement");
  if(!dfs)cyclic++;graphCases++;
 }
 return {groundCases,accepted,rejected,nestedRepeatedVariableCases:paired,dependencyGraphs:graphCases,cyclicGraphs:cyclic,explicitNegativeControls:4,scope:"FINITE_HOST_MODEL_ONLY"};
}
console.log(JSON.stringify(checkInferenceSoundness()));
