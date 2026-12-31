// Three durable acceptors, one decision slot, two unique ballots and two values.
// Atomic prepare quorum and durable proposal binding are assumptions; individual accept
// messages can be arbitrarily delayed. No network liveness, actual storage or effect proof.
function explore(mode='correct'){
 const init={a:Array.from({length:3},()=>[0,0,0]),bind:[0,0],votes:[0,0],chosen:0,crashed:0};
 const q=[init],seen=new Set([JSON.stringify(init)]),paths=[[]];let edges=0,prepares=0,accepts=0,crashes=0,denials=0,decisions=0;
 const bits=m=>[0,1,2].filter(i=>m&(1<<i));
 for(let k=0;k<q.length;k++){
  const s=q[k];if(s.chosen===3)return {fault:'conflicting decisions',trace:paths[k]};
  if(s.a.some(([p,b,v])=>p<b||(b===0)!==(v===0)))return {fault:'acceptor invariant',trace:paths[k]};
  const add=(event,t)=>{edges++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);paths.push([...paths[k],event]);}};
  for(let b=1;b<=2;b++){
   for(let mask=1;mask<8;mask++)for(let preferred=1;preferred<=2;preferred++){
    const ids=bits(mask);if(s.bind[b-1]||ids.length<(mode==='minority-prepare'?1:2)||ids.some(i=>s.a[i][0]>b)){denials++;continue;}
    const best=ids.map(i=>s.a[i]).reduce((x,y)=>x[1]>=y[1]?x:y,[0,0,0]);
    const v=mode==='ignore-adoption'?preferred:best[2]||preferred;
    const t=structuredClone(s);t.bind[b-1]=v;for(const i of ids)t.a[i][0]=b;
    add(`prepare ${b} quorum ${mask} value ${v}`,t);prepares++;
   }
   for(let i=0;i<3;i++){
    const v=s.bind[b-1];if(!v||s.a[i][0]>b&&mode!=='ignore-promise'){denials++;continue;}
    const t=structuredClone(s);t.a[i]=[Math.max(s.a[i][0],b),b,v];t.votes[b-1]|=1<<i;
    if(bits(t.votes[b-1]).length>=2){t.chosen|=v;decisions++;}
    add(`accept ${b} node ${i} value ${v}`,t);accepts++;
   }
  }
  for(let i=0;i<3;i++)if(!(s.crashed&(1<<i))){const t=structuredClone(s);t.crashed|=1<<i;if(mode==='forget-durable')t.a[i]=[0,0,0];add(`crash/reopen ${i}`,t);crashes++;}
 }
 return {states:q.length,edges,prepares,accepts,crashes,denials,decisions};
}
function verify(){const good=explore();if(good.fault||!good.decisions||!good.crashes)throw Error(JSON.stringify(good));const mutants={};for(const m of ['minority-prepare','ignore-adoption','ignore-promise','forget-durable']){const r=explore(m);if(!r.fault)throw Error('mutant survived '+m);mutants[m]=r;}return {good,mutants};}
console.log(JSON.stringify(verify()));
