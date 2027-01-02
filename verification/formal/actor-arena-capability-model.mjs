// Abstract bounded model; not a refinement proof of ActorArena.cs.
// Run: node verification/formal/actor-arena-capability-model.mjs
// Two non-reused pin identities, two allocation generations and two turn epochs.
// Assumes serialized atomic transitions and infallible reclaim; omits read loans and scratch.
function verify() {
  const mutations = ["none","metadata-only","early-free","duplicate-release","stale-generation"];
  const results=[];
  for (const mutant of mutations) {
    const start={turn:false,retired:false,freed:false,slot:0,epoch:0,issued:0,pins:0,ledger:0};
    const seen=new Set([JSON.stringify(start)]), queue=[[start,[]]];
    let edges=0, witness=null;
    for(let i=0;i<queue.length&&!witness;i++){
      const [s,path]=queue[i];
      const live=(s.pins&1)+((s.pins>>1)&1);
      const shouldFree=s.retired&&!s.turn&&live===0;
      if(s.ledger!==live || s.freed!==shouldFree || (s.pins&~s.issued)!==0) {witness=[...path,"lifetime invariant"];break;}
      const steps=[];
      const add=(name,delta)=>{
        const t={...s,...delta};
        if(t.retired&&!t.turn&&(mutant==="early-free"||t.ledger===0))t.freed=true;
        steps.push([name,t]);
      };
      if(!s.turn&&!s.retired&&s.epoch<2)add("enter",{turn:true,epoch:s.epoch+1});
      if(s.turn)add("exit",{turn:false});
      if(!s.retired)add("retire",{retired:true});
      if(s.turn&&!s.retired&&s.slot===0)add("issue generation 1",{slot:1});
      if(s.turn&&!s.retired&&s.slot===1)add("drop generation 1",{slot:2});
      if(s.turn&&!s.retired&&s.slot===2)add("issue generation 2",{slot:3});
      if(s.turn&&!s.retired&&s.slot===3)add("drop generation 2",{slot:4});
      if(s.turn&&!s.retired&&(s.slot===1||s.slot===3)){
        const genuine=s.slot===1?1:2;
        const probes=[["genuine",genuine,true,true],["metadata clone",genuine,false,false]];
        if(genuine===2)probes.push(["stale",1,true,false]);
        for(const [name,id,exact,expected] of probes){
          const accepted=(mutant==="metadata-only"||exact)&&(mutant==="stale-generation"||id===genuine);
          if(accepted!==expected){witness=[...path,name+" incorrectly "+(accepted?"accepted":"denied")];break;}
        }
      }
      if(witness)break;
      for(let p=0;p<2;p++){
        const bit=1<<p;
        if(s.turn&&!s.retired&&!(s.issued&bit))add("pin "+p,{issued:s.issued|bit,pins:s.pins|bit,ledger:s.ledger+1});
        if(s.pins&bit)add("release "+p,{pins:s.pins&~bit,ledger:s.ledger-1});
        else if(s.issued&bit)add("duplicate release "+p,{ledger:s.ledger-(mutant==="duplicate-release"?1:0)});
      }
      for(const [name,t] of steps){edges++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push([t,[...path,name]]);}}
    }
    if((mutant==="none")!==(!witness))throw Error("Unexpected result "+mutant);
    results.push({mutant,states:seen.size,edges,witness});
  }
  if(results[0].states<100||results[0].edges<200)throw Error("Model coverage unexpectedly reduced");
  return results;
}
for (const r of verify()) console.log(JSON.stringify(r));
