// Abstract resource counter model for bounded Java contextual lowering; not compiler execution.
function check(){
 const cap=64,initial=[0,0,0],key=s=>s.join(","),actions=[["let",1],["set",1],["alias",0],...Array.from({length:8},(_,i)=>["bind",i+1])];
 function explore(mutant){
  let queue=[initial],seen=new Set([key(initial)]),edges=0,denied=0;
  for(let q=0;q<queue.length;q++){const s=queue[q],[slots,aliases,local]=s;
   for(const [op,n] of actions){
    const expected=(op==="let"||op==="set"&&local===1||op==="bind"&&aliases<cap||op==="alias"&&aliases>0&&aliases<cap)&&slots+n<=cap;
    let next=null;
    if(op==="let"||op==="set"&&local===1){if(slots<cap||mutant==="off_by_one"&&slots===cap)next=[slots+1,aliases,1];}
    else if(op==="bind"&&aliases<cap&&(slots+n<=cap||mutant==="partial_capture"&&slots<cap))next=[slots+n,aliases+1,local];
    else if(op==="alias"&&aliases>0&&aliases<cap)next=[slots+(mutant==="alias_slot"?1:0),aliases+1,local];
    if(Boolean(next)!==expected)return {states:seen.size,edges,denied,violation:"admission"};
    if(!next){denied++;continue;}edges++;
    if(next[0]!==slots+n||next[0]>cap)return {states:seen.size,edges,denied,violation:"slot accounting"};
    const k=key(next);if(!seen.has(k)){seen.add(k);queue.push(next);}
   }
  }
  return {states:seen.size,edges,denied,violation:null};
 }
 const baseline=explore("none"),mutants=["off_by_one","partial_capture","alias_slot"].map(m=>({mutant:m,...explore(m)}));
 if(baseline.violation||mutants.some(x=>!x.violation))throw Error("model");
 return {baseline,mutants};
}
console.log(JSON.stringify(check(),null,2));
