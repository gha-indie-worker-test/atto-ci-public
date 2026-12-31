// HOST_ONLY serialized finite reference. Domain authority and private receipt construction assumed. No native refinement or crash durability.
function verify(){
 function explore(cap,maxId,mut="correct"){
  const init={owners:[0,0],nextOwner:1,nextReceipt:1,entries:[],history:[],bytes:0};
  const q=[{s:init,t:[]}],seen=new Set([JSON.stringify(init)]);let edges=0,accepted=0,denied=0,foreign=0,duplicate=0,exhaust=0;
  for(let i=0;i<q.length;i++){
   const {s,t}=q[i];
   function add(n,label,bad=false){
    edges++;
    if(bad||n.entries.length>cap||n.bytes>cap||n.bytes!==n.entries.reduce((a,e)=>a+e.bytes,0)||n.entries.some(e=>!n.owners.includes(e.owner))||new Set(n.entries.map(e=>e.id)).size!==n.entries.length||new Set(n.history.map(e=>e.id)).size!==n.history.length)
      return {violation:true,trace:[...t,label],before:s,after:n};
    const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push({s:n,t:[...t,label]});}return null;
   }
   let bad;
   for(let j=0;j<2;j++){
    const owner=s.owners[j],replace=o=>s.owners.map((x,k)=>k===j?o:x);
    if(!owner){if(s.nextOwner<=maxId){if((bad=add({...s,owners:replace(s.nextOwner),nextOwner:s.nextOwner+1},"open "+j)))return bad;}else exhaust++;continue;}
    if(!s.entries.some(e=>e.owner===owner)){if((bad=add({...s,owners:replace(0)},"close "+owner)))return bad;}
    else if(mut==="close-held"){if((bad=add({...s,owners:replace(0)},"close held "+owner)))return bad;}
    if(s.nextReceipt<=maxId||mut==="reuse-id"){
     for(const bytes of [0,1]){
      if(s.entries.length>=cap||s.bytes+bytes>cap){denied++;continue;}
      const id=s.nextReceipt>maxId?1:s.nextReceipt,e={id,owner,bytes};
      if((bad=add({...s,nextReceipt:s.nextReceipt>maxId?s.nextReceipt:s.nextReceipt+1,entries:[...s.entries,e],history:[...s.history,e],bytes:s.bytes+bytes},`reserve ${owner}/${id}/${bytes}`)))return bad;
     }
    }else exhaust++;
    for(const r of s.history)for(const domain of [0,1]){
      const e=s.entries.find(x=>x.id===r.id);
      const valid=domain===0&&r.owner===owner&&!!e&&e.owner===owner;
      const allow=valid||(mut==="ignore-owner"&&domain===0&&!!e)||(mut==="ignore-domain"&&r.owner===owner&&!!e)||(mut==="duplicate-release"&&domain===0&&r.owner===owner&&!e);
      if(!allow){denied++;if(domain===1)foreign++;if(!e)duplicate++;continue;}
      accepted++;
      const n={...s,entries:s.entries.filter(x=>x.id!==r.id),bytes:s.bytes-r.bytes};
      if((bad=add(n,`release ${owner}/${r.id}/domain${domain}`,!valid)))return bad;
    }
   }
  }
  return {violation:false,states:seen.size,edges,accepted,denied,foreign,duplicate,exhaust};
 }
 const configs=[];for(let cap=1;cap<=2;cap++)for(let ids=1;ids<=4;ids++)configs.push({cap,ids,...explore(cap,ids)});
 if(configs.some(x=>x.violation))throw Error("invariant");
 const controls=["ignore-owner","ignore-domain","duplicate-release","reuse-id","close-held"].map(m=>({mutation:m,...explore(2,3,m)}));
 if(controls.some(x=>!x.violation))throw Error("negative control escaped");
 const totals=Object.fromEntries(["states","edges","accepted","denied","foreign","duplicate","exhaust"].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
 return {configurations:configs.length,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
