// Bounded reserve-before-allocation and retained refund debt model.
function verify(){
 const init={live:0,pending:0,allocated:0,charge:0,phase:"idle",poison:false,retired:false};
 const key=JSON.stringify,check=(b,m)=>{if(!b)throw Error(m)};
 const ops=["reserve","alloc-ok","alloc-fail","publish","refund-ok","refund-fail","free-live","retire"];
 function step(s,a,m=""){
  const n={...s};
  switch(a){
   case "reserve":if(s.poison||s.retired||s.phase!=="idle"||s.charge===3)return null;n.pending=1;n.phase="reserved";if(m!=="late-charge")n.charge++;break;
   case "alloc-ok":if(s.phase!=="reserved")return null;n.allocated++;n.phase="prepared";break;
   case "alloc-fail":if(s.phase!=="reserved")return null;n.phase="refund";break;
   case "publish":if(s.phase!=="prepared")return null;n.live++;n.pending=0;n.phase="idle";if(m==="late-charge")n.charge++;break;
   case "refund-ok":if(s.phase!=="refund")return null;n.charge-=s.pending;n.pending=0;n.phase="idle";break;
   case "refund-fail":if(s.phase!=="refund")return null;n.poison=true;if(m==="drop-debt"){n.pending=0;n.phase="idle";}break;
   case "free-live":if(s.phase!=="idle"||s.live===0||s.retired)return null;n.live--;n.allocated--;n.pending=1;n.phase="refund";break;
   case "retire":if(s.retired||s.live||((s.pending||s.phase!=="idle")&&m!=="early-retire"))return null;n.retired=true;n.poison=true;break;
   default:return null;
  }
  return n;
 }
 const q=[init],seen=new Set([key(init)]);const mutants={"late-charge":0,"drop-debt":0,"early-retire":0};let checks=0,accepted=0,failed=0,settled=0;
 const valid=s=>s.charge===s.live+s.pending&&s.allocated<=s.charge&&s.allocated>=s.live&&s.charge>=0&&s.charge<=3&&(!s.retired||(!s.charge&&!s.allocated&&s.phase==="idle"));
 for(let i=0;i<q.length;i++)for(const a of ops){const s=q[i],n=step(s,a);checks++;if(n){accepted++;check(valid(n),"budget or premature retirement");if(a==="refund-fail")failed++;if(a==="refund-ok")settled++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}for(const m of Object.keys(mutants)){const x=step(s,a,m);if(x&&!valid(x))mutants[m]++;}}
 check(Object.values(mutants).every(n=>n>0),"mutants");
 return {states:seen.size,checks,accepted,failed,settled,mutants,scope:"unit payloads, capacity 3, serialized reservation/allocate/publish/refund, fail-atomic budget callbacks; not actual GC or native memory ordering"};
}
console.log(JSON.stringify(verify()));
