// Abstract bounded reference, not proof of C++ weak memory, physical retirement or liveness.
function verifyPump(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const explore=(mutation)=>{
  // Each pump has two slots, two nonrecycling generations, one owner.
  // Explore one pump; foreign-instance tickets explicitly tested as actions.
  const initial={sealed:false,retired:false,live:0,slots:[{g:0,p:0},{g:0,p:0}],fifo:[]};
  const q=[initial],key=s=>JSON.stringify(s),seen=new Set([key(initial)]);
  let edges=0,accepted=0,denied=0;
  const ops=[["seal",0,0,0,0],["drain",0,0,0,0],["drain",0,0,1,0],["finish",0,0,0,0],["finish",1,0,0,0],["retire",0,0,0,0]];
  for(let i=0;i<2;i++){
   ops.push(["reserve",i,0,0,0]);
   for(let g=1;g<=2;g++)for(let foreign=0;foreign<2;foreign++)for(const op of ["complete","cancel"])ops.push([op,i,g,0,foreign]);
  }
  for(let k=0;k<q.length;k++)for(const [op,i,g,thread,foreign] of ops){
   const s=q[k],n=JSON.parse(key(s)),slot=n.slots[i],old=s.slots[i];let ok=false;
   if(op==="seal"&&!s.sealed){n.sealed=true;ok=true}
   if(op==="reserve"&&!s.retired&&(!s.sealed||mutation==="reserve-after-seal")&&slot.p===0&&slot.g<2){slot.g++;slot.p=1;n.live++;ok=true}
   if((op==="complete"||op==="cancel")&&(!foreign||mutation==="foreign-ticket")&&(g===slot.g||mutation==="stale-ticket")&&
      (slot.p===1||(op==="cancel"&&slot.p===3&&mutation==="early-cancel"))){
     if(op==="complete"){slot.p=2;n.fifo.push(i)}
     else{slot.p=0;n.live--}
     ok=true;
   }
   if(op==="drain"&&(!thread||mutation==="foreign-drain")&&n.fifo.length&&(!n.slots.some(x=>x.p===3)||mutation==="double-drain")){
    const index=mutation==="lifo"?n.fifo.pop():n.fifo.shift();n.slots[index].p=3;ok=true;
    assert(index===s.fifo[0],"non-FIFO consumption");
   }
   if(op==="finish"&&slot.p===3){slot.p=0;n.live--;ok=true}
   if(op==="retire"&&s.sealed&&!s.retired&&(s.live===0||mutation==="early-retire")){n.retired=true;ok=true}
   assert(n.live===n.slots.filter(x=>x.p!==0).length&&n.live<=2,"credit conservation");
   assert(n.fifo.length===n.slots.filter(x=>x.p===2).length&&new Set(n.fifo).size===n.fifo.length&&n.fifo.every(j=>n.slots[j].p===2),"ready FIFO census");
   assert(n.slots.filter(x=>x.p===3).length<=1,"overlapping callbacks");
   assert(!n.retired||(n.sealed&&n.live===0),"early drain");
   if(ok){
    assert(op!=="reserve"||!s.sealed,"reservation after seal");
    assert((op!=="complete"&&op!=="cancel")||(!foreign&&g===old.g),"foreign or stale ticket accepted");
    assert(op!=="cancel"||old.p===1,"cancel released active callback");
    assert(op!=="drain"||thread===0,"foreign owner admitted");
    accepted++;
   }else{assert(key(n)===key(s),"denial mutated state");denied++}
   edges++;const id=key(n);if(!seen.has(id)){seen.add(id);q.push(n)}
  }
  return {states:seen.size,edges,accepted,denied};
 };
 const correct=explore(""),controls={};
 for(const m of ["reserve-after-seal","foreign-ticket","stale-ticket","early-cancel","foreign-drain","double-drain","lifo","early-retire"]){
  try{explore(m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}
  assert(controls[m]!=="ESCAPED","mutation escaped "+m);
 }
 return {correct,controls};
}
console.log(JSON.stringify(verifyPump()));
