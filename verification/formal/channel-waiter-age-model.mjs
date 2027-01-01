// Bounded abstract slot/registration order refinement model. Not runtime execution.
// Registration, cancellation, capture, stale-token checks and no-op; three slots, depth six.
function verifyChannelAge() {
  const capacity=3, alphabet=7, depth=6;
  let histories=0, transitions=0, captureChecks=0, staleChecks=0, physicalOrderWitnesses=0, staleSlotWitnesses=0;
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function visit(slots,ordered,next,retired,level) {
    if(level===depth){histories++;return;}
    for(let op=0;op<alphabet;op++){
      const s=slots.slice(), q=ordered.slice(), dead=retired.slice();let id=next;
      transitions++;
      if(op===0){
        const pos=s.findIndex(x=>x===null);
        const refPos=Array.from({length:capacity},(_,i)=>i).find(i=>!q.some(x=>x.slot===i));
        if((pos===-1)!==(refPos===undefined)||pos!==-1&&pos!==refPos)throw Error("slot admission");
        if(pos!==-1){s[pos]={slot:pos,id,callback:"cb"+id};q.push({slot:refPos,id,callback:"cb"+id});id++;}
      }else if(op>=1&&op<=3){
        const pos=op-1, token=s[pos];
        const index=q.findIndex(x=>x.slot===pos);
        if((token===null)!==(index===-1))throw Error("cancel presence");
        if(token!==null){dead.push(token);s[pos]=null;q.splice(index,1);}
      }else if(op===4){
        captureChecks++;
        const physical=s.filter(x=>x!==null);
        const actual=physical.slice().sort((a,b)=>a.id-b.id);
        if(!eq(actual,q))throw Error("age or callback pairing");
        if(!eq(physical,q))physicalOrderWitnesses++;
      }else if(op===5){
        for(const t of dead){
          staleChecks++;
          const resident=s[t.slot];
          const actual=resident!==null&&resident.id===t.id;
          const expected=q.some(x=>x.id===t.id&&x.slot===t.slot);
          if(actual||expected||actual!==expected)throw Error("stale token accepted");
          if(resident!==null)staleSlotWitnesses++;
        }
      }
      if(!eq(s.filter(x=>x!==null).slice().sort((a,b)=>a.id-b.id),q))throw Error("state divergence");
      visit(s,q,id,dead,level+1);
    }
  }
  visit(Array(capacity).fill(null),[],1,[],0);
  if(histories!==117649||transitions!==137256||!physicalOrderWitnesses||!staleSlotWitnesses)throw Error("coverage");
  return {histories,transitions,captureChecks,staleChecks,physicalOrderWitnesses,staleSlotWitnesses,scope:"abstract bounded model, not C# or NativeAOT"};
}
console.log(JSON.stringify(verifyChannelAge()));
