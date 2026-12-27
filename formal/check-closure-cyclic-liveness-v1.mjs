// Abstract CFG slot liveness at suspension boundaries, not SSA/runtime refinement.
// use is before kill in a block; suspend occurs at exit, after the kill.
// A live slot at the boundary may contain a newly defined value.
const edges=[[0,1],[0,2],[1,2],[2,1],[1,3],[2,3]];
function run(){
 let cases=0,liveCases=0,maxPasses=0;
 const mutants={oneSweep:0,ignoreKill:0,unreachable:0,beforeInsteadOfAfter:0};
 for(let mask=0;mask<64;mask++){
  const succ=Array.from({length:4},()=>[]);
  for(let i=0;i<edges.length;i++)if(mask&(1<<i))succ[edges[i][0]].push(edges[i][1]);
  const reach=new Set([0]),pending=[0];
  for(let j=0;j<pending.length;j++)for(const v of succ[pending[j]])if(!reach.has(v)){reach.add(v);pending.push(v)}
  for(let use=0;use<16;use++)for(let kill=0;kill<16;kill++){
   const bit=(m,i)=>!!(m&(1<<i));
   function solve(ignoreKill=false,oneSweep=false){
    const before=[false,false,false,false];let passes=0,changed;
    do{
     changed=false;passes++;
     for(let i=3;i>=0;i--){
      const next=bit(use,i)||((ignoreKill||!bit(kill,i))&&succ[i].some(j=>before[j]));
      if(next!==before[i]){before[i]=next;changed=true}
     }
     if(passes>5)throw Error("fixed point did not converge");
    }while(changed&&!oneSweep);
    return {before,after:succ.map(s=>s.some(j=>before[j])),passes};
   }
   const actual=solve(),single=solve(false,true),noKill=solve(true,false);
   maxPasses=Math.max(maxPasses,actual.passes);
   for(let suspend=0;suspend<4;suspend++){
    // Independent path search: a reachable use before any overwrite is a witness.
    const queue=[...succ[suspend]],seen=new Set();let witness=false;
    for(let k=0;k<queue.length;k++){
     const node=queue[k];if(seen.has(node))continue;seen.add(node);
     if(bit(use,node)){witness=true;break}
     if(!bit(kill,node))queue.push(...succ[node]);
    }
    const expected=reach.has(suspend)&&witness;
    const got=reach.has(suspend)&&actual.after[suspend];
    if(got!==expected)throw Error(JSON.stringify({mask,use,kill,suspend}));
    cases++;if(got)liveCases++;
    if((reach.has(suspend)&&single.after[suspend])!==got)mutants.oneSweep++;
    if((reach.has(suspend)&&noKill.after[suspend])!==got)mutants.ignoreKill++;
    if(actual.after[suspend]!==got)mutants.unreachable++;
    if((reach.has(suspend)&&actual.before[suspend])!==got)mutants.beforeInsteadOfAfter++;
   }
  }
 }
 for(const [name,count] of Object.entries(mutants))if(!count)throw Error("surviving "+name);
 return {cases,liveCases,maxPasses,mutants};
}
console.log(JSON.stringify(run()));
