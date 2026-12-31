// HOST_ONLY: exact BigInt partition representatives; not Atto compiler or parser.
function switchProof(){
 const min=-(1n<<63n),max=(1n<<63n)-1n;
 const vals=[min,-1n,0n,5n,7n,8n,max];
 const atoms=vals.flatMap(v=>[{k:"eq",v},{k:"lt",v},{k:"ge",v}]);
 const evalLabel=(a,x)=>a.k==="eq"?x===a.v:a.k==="lt"?x<a.v:x>=a.v;
 let programs=0,cells=0,mutants=0;
 const check=arms=>{
  const cuts=new Set([min,max+1n]);for(const a of arms){cuts.add(a.v);if(a.k==="eq")cuts.add(a.v+1n);}
  const xs=[...cuts].sort((a,b)=>a<b?-1:a>b?1:0).filter(x=>x<=max);
  const plan=[];for(let i=0;i<arms.length;){if(arms[i].k!=="eq"){plan.push({p:arms[i],i});i++;continue;}const m=new Map();while(i<arms.length&&arms[i].k==="eq"){if(!m.has(arms[i].v))m.set(arms[i].v,i);i++;}plan.push({m});}
  for(const x of xs){const ref=arms.findIndex(a=>evalLabel(a,x));let got=-1;for(const block of plan){if(block.m){if(block.m.has(x)){got=block.m.get(x);break;}}else if(evalLabel(block.p,x)){got=block.i;break;}}
   if(ref!==got)throw Error("partition proof failure");
   const fast=arms.findIndex(a=>a.k==="eq"&&evalLabel(a,x));if(fast!==-1&&fast!==ref)mutants++;cells++;
  }programs++;
 };
 for(const a of atoms){check([a]);for(const b of atoms){check([a,b]);for(const c of atoms)check([a,b,c]);}}
 if(!mutants)throw Error("hoisting mutant survived");return {programs,cells,mutants};
}
console.log(JSON.stringify(switchProof()));
