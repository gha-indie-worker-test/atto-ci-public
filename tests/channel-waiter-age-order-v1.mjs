// Independent bounded waiter registration-age oracle.
function waiterAgeModel(){
  const initial={next:1,slots:[0,0,0,0],order:[]};
  const events=[{op:"register"},{op:"notify"},...Array.from({length:6},(_,i)=>({op:"cancel",id:i+1}))];
  const key=JSON.stringify;
  function run(fault=""){
    const states=[initial],seen=new Set([key(initial)]);let transitions=0,recycled=false;
    for(let i=0;i<states.length;i++){
      const s=states[i];
      for(const e of events){
        const n={next:s.next,slots:[...s.slots],order:[...s.order]};transitions++;
        if(e.op==="register"&&s.next<=6&&s.slots.includes(0)){
          const slot=s.slots.indexOf(0);recycled ||= s.slots.slice(slot+1).some(Boolean);
          n.slots[slot]=s.next;n.order.push(s.next);n.next++;
        }else if(e.op==="cancel"&&s.slots.includes(e.id)){
          n.slots[n.slots.indexOf(e.id)]=0;n.order=n.order.filter(id=>id!==e.id);
        }else if(e.op==="notify"){
          let got=s.slots.filter(Boolean);
          if(fault!=="slot_order")got.sort((a,b)=>fault==="descending"?b-a:a-b);
          if(fault==="omit_oldest"&&got.length)got.shift();
          if(fault==="duplicate"&&got.length)got.push(got[0]);
          if(key(got)!==key(s.order))return {violation:true,transitions,state:s,got};
        }
        const physical=n.slots.filter(Boolean).sort((a,b)=>a-b);
        if(key(physical)!==key(n.order))throw Error("reference invariant violated");
        const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n)}
      }
    }
    if(!recycled)throw Error("reuse not covered");
    return {violation:false,states:states.length,transitions,recycled};
  }
  const normal=run(),mutants=["slot_order","descending","omit_oldest","duplicate"].map(fault=>({fault,...run(fault)}));
  if(normal.violation||mutants.some(m=>!m.violation))throw Error("model failed");
  return {normal,mutants,scope:"HOST_ONLY: four reusable slots, six monotonic identities, atomic capture; no concurrent fairness or progress claim"};
}
console.log(JSON.stringify(waiterAgeModel(),null,2));
