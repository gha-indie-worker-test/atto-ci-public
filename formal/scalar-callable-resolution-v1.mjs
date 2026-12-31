// Finite reference for an explicitly nonrecursive scalar profile; not parser, runtime, or general recursion semantics.
function verifyCallableResolution() {
 const names=["a","b","pair","main"], n=names.length;
 const perms=[];
 function permute(prefix,left){if(!left.length){perms.push(prefix);return;}for(const x of left)permute([...prefix,x],left.filter(y=>x!==y));}
 permute([], [0,1,2,3]);
 const edges=[];for(let a=0;a<n;a++)for(let b=0;b<n;b++)if(a!==b)edges.push([a,b]);
 function plan(decls, arcs, mutant=""){
  const index=new Map(decls.map((d,i)=>[d,i]));
  if(index.size!==n)return null;
  if(mutant==="source_order"&&arcs.some(([a,b])=>index.get(b)>=index.get(a)))return null;
  const color=Array(n).fill(0),order=[];
  function visit(a){
   if(color[a]===2)return true;
   if(color[a]===1)return mutant==="ignore_cycle";
   color[a]=1;
   for(const [x,b] of arcs)if(x===a&&!visit(b))return false;
   color[a]=2;order.push(a);return true;
  }
  for(const a of [...decls].sort((a,b)=>a-b))if(!visit(a))return null;
  return mutant==="reverse"?order.reverse():order;
 }
 const valid=(order,arcs)=>order!==null&&order.length===n&&new Set(order).size===n&&arcs.every(([a,b])=>order.indexOf(b)<order.indexOf(a));
 let graphs=0,acyclic=0,checks=0,selfLoops=0;
 const mutants={source_order:0,reverse:0,ignore_cycle:0};
 for(let mask=0;mask<2**edges.length;mask++){
  const arcs=edges.filter((_,i)=>mask&(1<<i));
  // Independent oracle enumerates every possible topological order.
  const accepted=perms.some(p=>valid(p,arcs));
  graphs++;if(accepted)acyclic++;
  let canonical=null;
  for(const decls of perms){
   const result=plan(decls,arcs);
   if((result!==null)!==accepted||accepted&&!valid(result,arcs))throw Error("resolution mismatch");
   if(accepted){const key=result.join(",");if(canonical!==null&&canonical!==key)throw Error("noncanonical resolution");canonical=key;}
   checks++;
   for(const m of Object.keys(mutants)){const bad=plan(decls,arcs,m);if((bad!==null)!==accepted||accepted&&!valid(bad,arcs))mutants[m]++;}
  }
 }
 for(let i=0;i<n;i++)for(const decls of perms){if(plan(decls,[[i,i]])!==null)throw Error("self cycle accepted");selfLoops++;}
 if(graphs!==4096||acyclic!==543||checks!==98304||selfLoops!==96||Object.values(mutants).some(x=>x===0))throw Error("coverage mismatch");
 return {graphs,acyclic,cyclic:graphs-acyclic,checks,selfLoops,mutants,scope:"finite abstract nonrecursive scalar declaration graph only"};
}
console.log(JSON.stringify(verifyCallableResolution()));
