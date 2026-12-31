// Backend-neutral reference for synchronous scalar SSA logical-cell count.
// Assumes distinct entry cells, operand reads before writes, mandatory checked result,
// no spilling/recomputation, terminal-use union, and no physical stack claim.
function verify(){
 const eq=(x,y)=>{if(x!==y)throw Error("cell bound mismatch: "+x+" vs "+y)};
 let cases=0,reused=0,reads=0;const mutants={earlyOverwrite:0,omitTerminalUse:0,omitDeadResult:0};
 function evaluate(arity,ops,terminal,mode="correct"){
  const n=arity+ops.length,last=Array(n).fill(-1),owner=Array.from({length:arity},(_,i)=>i),map=owner.slice();
  for(let i=0;i<ops.length;i++)for(const v of ops[i])if(v>=0)last[v]=i;
  if(mode!=="omitTerminalUse")for(const v of terminal)last[v]=ops.length;
  let bad=false;
  for(let i=0;i<ops.length;i++){
   const v=arity+i;
   if(mode==="omitDeadResult"&&last[v]<0){bad=true;continue}
   if(mode==="earlyOverwrite"){
    let s=owner.findIndex(x=>last[x]<=i);if(s<0)s=owner.length;
    owner[s]=v;map[v]=s;
    for(const x of ops[i])if(x>=0&&owner[map[x]]!==x)bad=true;
   }else{
    for(const x of ops[i])if(x>=0&&owner[map[x]]!==x)bad=true;
    let s=owner.findIndex(x=>last[x]<=i);if(s<0)s=owner.length;
    owner[s]=v;map[v]=s;
   }
  }
  for(const v of terminal)if(owner[map[v]]!==v)bad=true;
  return {cells:owner.length,bad};
 }
 function visit(a,ops){
  const n=a+ops.length;
  for(let mask=0;mask<2**n;mask++){
   const terminal=Array.from({length:n},(_,i)=>i).filter(i=>mask&(1<<i));
   // Independent lower bound: scan future uses directly, plus mandatory result cell.
   let lower=a;
   for(let i=0;i<ops.length;i++){
    let live=0;for(let v=0;v<a+i;v++)if(terminal.includes(v)||ops.slice(i+1).some(o=>o.includes(v)))live++;
    lower=Math.max(lower,live+1);
   }
   const p=evaluate(a,ops,terminal);eq(p.cells,lower);eq(p.bad,false);cases++;reads+=terminal.length+ops.flat().filter(v=>v>=0).length;if(p.cells<n)reused++;
   for(const m of Object.keys(mutants))if(evaluate(a,ops,terminal,m).bad)mutants[m]++;
  }
  if(ops.length===3)return;
  for(let x=-1;x<n;x++)for(let y=-1;y<n;y++)visit(a,[...ops,[x,y]]);
 }
 for(let a=0;a<=3;a++)visit(a,[]);
 for(const v of Object.values(mutants))if(!v)throw Error("mutant survived");
 return {cases,reused,reads,mutants};
}
console.log(JSON.stringify(verify()));
