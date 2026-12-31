// HOST_ONLY finite serial ledger abstraction, 3 fixed receipt identities; 2 owners, 1-2 item batches. No native refinement.
function verify(){
 const owners=[0,0,1];
 function explore(cap,mut="correct"){
  const init={active:[true,true,true],bytes:[0,0,0],slots:3,total:0};
  const queue=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]);
  let accepted=0,rejected=0,edges=0,retires=0,duplicate=0,foreign=0,stale=0,over=0;
  const sum=x=>x.reduce((a,b)=>a+b,0);
  const invariant=s=>s.slots===s.active.filter(Boolean).length&&s.total===sum(s.bytes)&&s.total<=cap&&s.bytes.every((b,i)=>b>=0&&(s.active[i]||b===0));
  function reason(s,owner,changes){
   if(new Set(changes.map(c=>c.id)).size!==changes.length)return "duplicate";
   if(changes.some(c=>owners[c.id]!==owner))return "foreign";
   if(changes.some(c=>!s.active[c.id]||s.bytes[c.id]!==c.expected))return "stale";
   if(s.total+sum(changes.map(c=>c.replacement-c.expected))>cap)return "over";
   return null;
  }
  for(let i=0;i<queue.length;i++){
   const {s,trace}=queue[i];
   function push(t,label,bad=false){
    edges++;
    if(bad||!invariant(t))return {violation:true,trace:[...trace,label],before:s,after:t};
    const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push({s:t,trace:[...trace,label]});}
    return null;
   }
   for(let owner=0;owner<2;owner++){
    const changes=[];for(let id=0;id<3;id++)for(let expected=0;expected<=2;expected++)for(let replacement=0;replacement<=2;replacement++)changes.push({id,expected,replacement});
    for(let a=0;a<changes.length;a++)for(let b=-1;b<changes.length;b++){
     const batch=b<0?[changes[a]]:[changes[a],changes[b]];
     const why=reason(s,owner,batch);
     const allowed=!why||(mut==="ignore-owner"&&why==="foreign")||(mut==="ignore-duplicate"&&why==="duplicate");
     let t=s;
     if(allowed){
      const bytes=[...s.bytes];for(const c of batch)bytes[c.id]=c.replacement;
      t={...s,bytes,total:sum(bytes)};accepted++;
     }else{
      rejected++;if(why==="duplicate")duplicate++;if(why==="foreign")foreign++;if(why==="stale")stale++;if(why==="over")over++;
      if(mut==="partial-commit"&&batch.length===2&&!reason(s,owner,[batch[0]])){
       const bytes=[...s.bytes];bytes[batch[0].id]=batch[0].replacement;t={...s,bytes,total:sum(bytes)};
      }
     }
     const expected=[...s.bytes];if(!why)for(const c of batch)expected[c.id]=c.replacement;
     const bad=(allowed!==!why)||JSON.stringify(t.bytes)!==JSON.stringify(expected);
     const r=push(t,`batch owner=${owner} ${JSON.stringify(batch)} ${why||"ok"}`,bad);if(r)return r;
    }
   }
   for(let j=0;j<3;j++)if(s.active[j]){
    retires++;
    const active=s.active.map((x,k)=>k===j?false:x),bytes=s.bytes.map((x,k)=>k===j&&mut!=="leak-retirement"?0:x);
    const r=push({active,bytes,slots:s.slots-1,total:sum(bytes)},`retire ${j}`);if(r)return r;
   }
  }
  return {violation:false,states:seen.size,edges,accepted,rejected,retires,duplicate,foreign,stale,over};
 }
 const configs=[1,2,3,4].map(cap=>({cap,...explore(cap)}));
 if(configs.some(x=>x.violation))throw Error("invariant failed");
 const controls=["ignore-owner","ignore-duplicate","partial-commit","leak-retirement"].map(m=>({mutation:m,...explore(3,m)}));
 if(controls.some(x=>!x.violation))throw Error("mutation escaped");
 const totals=Object.fromEntries(["states","edges","accepted","rejected","retires","duplicate","foreign","stale","over"].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
 return {configurations:configs.length,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
