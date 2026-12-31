// Bounded sequential safety abstraction, not native implementation proof.
function verifyStagedArena() {
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const cap=3, payloads=[1,2];
  const initial={slots:[{g:1,v:0},{g:1,v:0}],staging:1,sourceAlive:true,retired:false,epoch:1};
  const clone=s=>({...s,slots:s.slots.map(x=>({...x}))});
  const key=s=>JSON.stringify(s);
  const seen=new Set([key(initial)]), queue=[initial], coverage=new Set();let edges=0;
  function invariant(s) {
    assert(s.slots.every(x=>x.g>=0&&x.g<=cap&&(!x.v||x.g>0)),"slot generation/ownership");
    assert(!s.retired||s.slots.every(x=>x.v===0),"retired arena retains values");
  }
  for(let cursor=0;cursor<queue.length;cursor++){
    const s=queue[cursor];invariant(s);
    function emit(name,change,check) {
      const n=clone(s);change(n);invariant(n);check?.(n);edges++;coverage.add(name);
      const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n)}
    }
    for(const v of payloads)if(s.sourceAlive)emit("source_mutates",n=>{n.staging=v},n=>assert(key(n.slots)===key(s.slots),"source mutation aliases copy"));
    if(s.sourceAlive)emit("source_destroy",n=>{n.sourceAlive=false},n=>assert(key(n.slots)===key(s.slots),"source retirement invalidates copy"));
    for(const auth of [false,true])for(const valid of [false,true]){
      const eligible=!s.retired&&auth&&valid;
      const i=s.slots.findIndex(x=>x.g>0&&x.v===0);
      const accepted=eligible&&i>=0;
      emit(accepted?"copy":eligible?"full":"reject",n=>{if(accepted)n.slots[i].v=s.staging},n=>{
        if(!accepted)assert(key(n)===key(s),"failure modifies arena");
        else {
          assert(n.slots[i].v===s.staging&&n.slots[i].g===s.slots[i].g,"copy not fresh");
          for(let j=0;j<n.slots.length;j++)if(j!==i)assert(key(n.slots[j])===key(s.slots[j]),"neighbor corrupted");
        }
      });
    }
    if(!s.retired){
      for(let i=0;i<s.slots.length;i++)if(s.slots[i].v){
        for(let token=1;token<=cap;token++){
          const valid=token===s.slots[i].g;
          emit(valid?(token===cap?"generation_exhausted":"drop"):"stale_drop",n=>{if(valid){n.slots[i].v=0;n.slots[i].g=token===cap?0:token+1}},n=>{
            if(!valid)assert(key(n)===key(s),"stale handle modifies slot");
            else assert(n.slots[i].v===0&&n.slots[i].g!==token,"old authority retained");
          });
        }
      }
      if(s.epoch<3)emit("turn_advance",n=>{n.epoch++},n=>assert(key(n.slots)===key(s.slots),"turn changes live payload"));
      emit("arena_retire",n=>{n.retired=true;n.slots.forEach(x=>x.v=0)});
    }
  }
  for(const name of ["copy","full","reject","stale_drop","drop","generation_exhausted","source_destroy","source_mutates","turn_advance","arena_retire"])assert(coverage.has(name),"missing "+name);
  return {states:queue.length,transitions:edges,coverage:[...coverage].sort(),bounds:"2 slots, 3 generations, 2 payload values, 3 turns"};
}
console.log(JSON.stringify(verifyStagedArena(),null,2));
