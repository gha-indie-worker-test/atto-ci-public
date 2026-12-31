// Sufficient direct synchronization chain, not complete language memory-model semantics.
console.log(JSON.stringify((function verify(){
 const n=4,full=(1<<n)-1;
 let orders=[];
 function enumerate(order,issued,released){
  if(released===full){orders.push(order);return;}
  for(let i=0;i<n;i++){let b=1<<i;
   if(!(issued&b))enumerate([...order,`A${i}`],issued|b,released);
   else if(!(released&b))enumerate([...order,`L${i}`],issued,released|b);
  }
 }
 enumerate([],0,0);
 function examine(order,mut){
  const atomic=["P",...order,"U"], edges=new Map();
  function add(a,b){if(!edges.has(a))edges.set(a,new Set());edges.get(a).add(b);}
  add("W","P");add("P","U");
  for(let i=0;i<n;i++){add(`A${i}`,`R${i}`);add(`R${i}`,`L${i}`);}
  for(let i=1;i<atomic.length;i++){
   const a=atomic[i-1],b=atomic[i];
   const release=!(mut==="publication-relaxed"&&a==="P")&&!(mut==="reader-release-relaxed"&&a==="L0");
   const acquire=!(mut==="reader-acquire-relaxed"&&b==="A0")&&!(mut==="reuse-relaxed"&&b==="U");
   if(release&&acquire)add(a,b);
  }
  function reachable(a,b){const todo=[a],seen=new Set(todo);for(let i=0;i<todo.length;i++){if(todo[i]===b)return true;for(const x of edges.get(todo[i])??[]){if(!seen.has(x)){seen.add(x);todo.push(x);}}}return false;}
  let badPublication=0,badReuse=0;
  for(let i=0;i<n;i++){if(!reachable("W",`R${i}`))badPublication++;if(!reachable(`R${i}`,"U"))badReuse++;}
  return {badPublication,badReuse};
 }
 const positive={orders:orders.length,publicationChecks:orders.length*n,reuseChecks:orders.length*n};
 if(orders.length!==2520)throw Error("coverage");
 for(const order of orders){const r=examine(order,null);if(r.badPublication||r.badReuse)throw Error("missing HB");}
 const negative={};
 for(const m of ["publication-relaxed","reader-release-relaxed","reader-acquire-relaxed","reuse-relaxed"]){
  let broken=0,example=null;
  for(const order of orders){const r=examine(order,m);if(r.badPublication||r.badReuse){broken++;if(!example)example={order,...r};}}
  if(!broken)throw Error("undetected: "+m);negative[m]={broken,example};
 }
 return {readers:n,positive,negative,scope:"sufficient immediate-predecessor synchronization chain; missing edges are abstract proof failures, not language-level allowed executions"};
})(),null,2));
