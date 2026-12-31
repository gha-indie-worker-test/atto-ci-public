// Finite SC model, not a runtime implementation. Two reader slots, two ticket issuances per slot, two publications.
// Logical outstanding receipt state is independent of pin counts; physical finish precedes retirement.
// Saturation rejects new admission; delayed duplicate or stale receipts do not mutate the state.
function checkRetirement(){
 const LIMIT=2, first={gen:0,pubs:0,slots:[0,0],counts:[0,0],handles:[{epoch:0,issued:0,phase:"free",slot:-1,g:-1},{epoch:0,issued:0,phase:"free",slot:-1,g:-1}]};
 const key=JSON.stringify;
 const replace=(xs,i,x)=>xs.map((v,j)=>i===j?x:v);
 function bad(s){
   if(s.gen!==s.pubs)return "publication generation wrapped";
   if(s.slots[s.gen%2]!==s.gen)return "active slot mismatch";
   const counts=[0,0];
   for(const h of s.handles){
     if(h.epoch!==h.issued)return "reader ticket generation wrapped";
     if(h.phase!=="free"){
       counts[h.slot]++;
       if(h.phase!=="quiescent"&&s.slots[h.slot]!==h.g)return "live snapshot overwritten";
     }
   }
   if(key(counts)!==key(s.counts))return "pin count differs from outstanding receipts";
   return null;
 }
 function* moves(s,fault){
   const active=s.gen%2,inactive=1-active;
   for(let i=0;i<2;i++){
     const h=s.handles[i];
     const change=(h2,counts=s.counts)=>({...s,handles:replace(s.handles,i,h2),counts});
     const inc=(slot,delta)=>replace(s.counts,slot,s.counts[slot]+delta);
     if(h.phase==="free"&&(h.issued<LIMIT||(fault==="ticket_wrap"&&h.issued===LIMIT))){
       yield [`acquire ${i}`,change({epoch:(h.epoch+1)%(LIMIT+1),issued:h.issued+1,phase:"live",slot:active,g:s.gen},inc(active,1))];
     }
     if(h.phase==="live")yield [`cancel ${i}`,change({...h,phase:"cancelled"},fault==="cancel_release"?inc(h.slot,-1):s.counts)];
     if(h.phase==="live"||h.phase==="cancelled")yield [`physical finish ${i}`,change({...h,phase:"quiescent"})];
     if(h.phase==="quiescent")yield [`retire exact ${i}:${h.epoch}`,change({...h,phase:"free"},inc(h.slot,-1))];
     // Arbitrary delayed receipts may refer to an earlier issuance, or duplicate a retired receipt.
     for(let token=1;token<=h.issued;token++){
       if(h.phase==="free"&&token===h.epoch&&fault==="duplicate_release")yield [`duplicate retire ${i}:${token}`,change(h,inc(h.slot,-1))];
       if(h.phase!=="free"&&token!==h.epoch&&fault==="stale_release")yield [`stale retire ${i}:${token}`,change(h,inc(h.slot,-1))];
     }
   }
   if(s.counts[inactive]===0&&(s.pubs<LIMIT||(fault==="publication_wrap"&&s.pubs===LIMIT))){
     const g=(s.gen+1)%(LIMIT+1);
     yield ["publish", {...s,gen:g,pubs:s.pubs+1,slots:replace(s.slots,inactive,g)}];
   }
 }
 function explore(fault){
   const queue=[first],parents=[null],seen=new Set([key(first)]);let edges=0;
   for(let i=0;i<queue.length;i++){
     const s=queue[i],violation=bad(s);
     if(violation){let trace=[],j=i;while(parents[j]){const [p,label]=parents[j];trace.push(label);j=p;}return {states:queue.length,edges,violation,trace:trace.reverse()};}
     for(const [label,n] of moves(s,fault)){
       edges++;const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n);parents.push([i,label]);}
     }
   }
   return {states:queue.length,edges,violation:null};
 }
 const faults=[null,"cancel_release","duplicate_release","stale_release","ticket_wrap","publication_wrap"];
 const results=faults.map(f=>({fault:f??"baseline",...explore(f)}));
 if(results.some((r,i)=>Boolean(r.violation)!==Boolean(i)))throw Error(JSON.stringify(results));
 return results;
}
for (const result of checkRetirement()) console.log(JSON.stringify(result));
