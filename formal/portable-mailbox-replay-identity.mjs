// Experimental bounded logical identity reference. Never derive authority from the payload.
function model(){
  // A logical send ID is allocated by the trusted runtime before reservation.
  const ids=[1,2,3], values=new Map([[1,7],[2,7],[3,8]]);
  const orders=[[]];
  for(let i=0;i<orders.length;i++)for(const id of ids)
    if(!orders[i].includes(id))orders.push([...orders[i],id]);
  const eq=(a,b)=>a.actor===b.actor&&a.generation===b.generation&&a.send===b.send;
  const logical=(id,generation)=>({actor:1,generation,send:id});
  let schedules=0,checks=0,matched=0,denied=0,rawDisagreements=0,payloadAlias=0,stale=0;
  for(const order of orders)for(const generation of [1,2]){
    schedules++;
    // Omitted reservations are rolled back; committed publication order is FIFO.
    const rust=new Map(order.map(id=>[id,logical(id,generation)]));
    const llvm=new Map(order.map((id,i)=>[i+1,logical(id,generation)]));
    for(let i=0;i<order.length;i++){
      const id=order[i], a=rust.get(id), b=llvm.get(i+1);
      if(!eq(a,b))throw Error("mapping disagreement");
      if(id!==i+1)rawDisagreements++;
      for(const candidate of ids)for(const g of [1,2]){
        const expected=logical(candidate,g);
        const allow=eq(expected,a), other=eq(expected,b);
        checks++;
        if(allow!==other||allow!==(candidate===id&&g===generation))throw Error("incorrect admission");
        if(allow)matched++;else{
          denied++;
          if(g===generation&&values.get(candidate)===values.get(id))payloadAlias++;
          if(g!==generation&&candidate===id)stale++;
        }
      }
    }
    for(const id of ids)if(!order.includes(id)&&rust.has(id))throw Error("aborted reservation mapped");
    if(rust.size!==order.length||llvm.size!==order.length)throw Error("mapping not injective");
  }
  if(!rawDisagreements||!payloadAlias||!stale)throw Error("missing negative witnesses");
  return {scope:"bounded abstract logical identity mapping, not backend execution",schedules,checks,matched,denied,rawDisagreements,payloadAlias,stale};
}
console.log(JSON.stringify(model(),null,2));
