// Source-independent batch publication model. Not a compiler, SQLite, or runtime proof.
// Two immutable compiler graph identities A/B, monotonically increasing incarnations,
// two publishers and two qualified receiving keys. Batch candidates remain non-promoting.
function verify(fault=""){
 const initial={epoch:1,graph:0,rev:0,rows:[],pins:[null,null]};
 const key=JSON.stringify,states=[initial],seen=new Set([key(initial)]);
 const choices=[[],[[0,0]],[[1,0]],[[0,1],[1,0]],[[0,0],[0,1]],[[1,2]]];
 const check=(b,m)=>{if(!b)throw Error(m)};
 let attempts=0,accepted=0,stale=0,invalid=0,aba=0,cleared=0;
 const add=t=>{const k=key(t);if(!seen.has(k)){seen.add(k);states.push(t)}};
 for(let i=0;i<states.length;i++){
  const s=states[i];
  check(s.rows.every(r=>r[1]!==2),"negative evidence stored");
  check(new Set(s.rows.map(r=>r[0])).size===s.rows.length,"duplicate receiver");
  check(s.rev!==0||s.rows.length===0,"unpublished data");
  for(let c=0;c<2;c++){
   let t=JSON.parse(key(s));t.pins[c]=[s.epoch,s.graph,s.rev];add(t);
   if(!s.pins[c])continue;
   for(const batch of choices){
    attempts++;t=JSON.parse(key(s));const [e,g,v]=s.pins[c];
    const exact=e===s.epoch&&g===s.graph&&v===s.rev;
    const valid=new Set(batch.map(r=>r[0])).size===batch.length&&batch.every(r=>r[1]!==2);
    const permit=(fault==="ignore_epoch"?g===s.graph&&v===s.rev:fault==="ignore_revision"?e===s.epoch&&g===s.graph:exact)
      &&(fault==="allow_duplicate"?batch.every(r=>r[1]!==2):valid)&&s.rev<2;
    if(permit){t.rows=batch.map(r=>r.slice());t.rev++;accepted++;}
    else if(!exact)stale++;else if(!valid)invalid++;
    if(!exact||!valid||s.rev===2)check(key(t)===key(s),"rejected publication changed state");
    else {check(t.rev===s.rev+1&&key(t.rows)===key(batch),"valid batch not atomically published");}
    if(e!==s.epoch&&g===s.graph&&v===s.rev)aba++;
    add(t);
   }
  }
  if(s.epoch<3)for(const g of [0,1]){
   const t=JSON.parse(key(s));t.epoch++;t.graph=g;t.rev=0;
   if(fault!=="retain_rows")t.rows=[];
   check(t.rows.length===0,"parent replacement retained links");
   if(s.rows.length)cleared++;
   add(t);
  }
 }
 check(accepted&&stale&&invalid&&aba&&cleared,"missing coverage");
 return {states:states.length,attempts,accepted,stale,invalid,aba,cleared};
}
const result=verify();
const mutants={ignore_epoch:"rejected publication changed state",ignore_revision:"rejected publication changed state",allow_duplicate:"rejected publication changed state",retain_rows:"parent replacement retained links"};
for(const [m,reason] of Object.entries(mutants)){
 let caught=false;try{verify(m)}catch(e){if(e.message!==reason)throw e;caught=true}
 if(!caught)throw Error("undetected mutant "+m);
}
console.log(JSON.stringify({...result,mutants:Object.keys(mutants).length}));
