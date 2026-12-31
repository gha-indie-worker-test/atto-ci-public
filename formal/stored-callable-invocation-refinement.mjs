// Bounded abstract repeated invocation trace, not production compiler proof.
const report=(function storedInvocationRefinement(){
 const values=[-2,0,3,"trap"], plans=[[],[0],[1],[0,1],[1,0],[0,0],[1,1],[0,1,0],[1,0,1]];
 let checks=0,traps=0;const caught={late:0,consume:0,skip:0,reorder:0};
 const reference=(snapshot,ambient,plan,args)=>{
  const trace=[];let sum=0;
  for(const slot of plan){trace.push(["arg",slot]);const arg=args[slot];if(arg==="trap")return {trace,trap:true};
   trace.push(["invoke",slot,snapshot]);sum+=snapshot-arg;}
  return {trace,sum};
 };
 const lowered=(snapshot,ambient,plan,args,mut="")=>{
  const trace=[];let sum=0,live=true;
  const sequence=mut==="reorder"?[...plan].sort():plan;
  for(const slot of sequence){
   if(!live)return {trace,trap:true};
   trace.push(["arg",slot]);const v=args[slot];if(v==="trap"){if(mut==="skip")continue;return {trace,trap:true};}
   const c=mut==="late"?ambient:snapshot;trace.push(["invoke",slot,c]);sum+=c-v;if(mut==="consume")live=false;
  }return {trace,sum};
 };
 for(const snapshot of [-2,0,3])for(const ambient of [-2,0,3])for(const plan of plans)for(const a of values)for(const b of values){
  const expected=reference(snapshot,ambient,plan,[a,b]);if(JSON.stringify(expected)!==JSON.stringify(lowered(snapshot,ambient,plan,[a,b])))throw Error("trace refinement");
  checks++;if(expected.trap)traps++;
  for(const m of Object.keys(caught))if(JSON.stringify(expected)!==JSON.stringify(lowered(snapshot,ambient,plan,[a,b],m)))caught[m]++;
 }
 if(Object.values(caught).some(n=>n===0))throw Error("mutation escaped");
 return {checks,traps,success:checks-traps,caught};
})();
console.log(JSON.stringify(report,null,2));
