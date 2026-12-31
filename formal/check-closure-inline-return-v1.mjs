// Abstract two-slot caller-owned result transaction, finite model; not a production ABI proof.
function verifyInlineReturns(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 // A bounded single return transaction, two reusable caller-owned slots.
 // Each capture is a resource token. A committed result owns its tokens.
 const initial={slots:[{phase:0,g:0,k:0},{phase:0,g:0,k:0}],txn:-1,created:0,dropped:0};
 const actions=[{op:"begin",i:0},{op:"begin",i:1},{op:"init"},{op:"commit"},{op:"abort"},{op:"destroy",i:0},{op:"destroy",i:1}];
 for(let i=0;i<2;i++)for(let g=0;g<=2;g++)actions.push({op:"call",i,g});
 const transition=(s,a,mut="")=>{
  const q={...s,slots:s.slots.map(x=>({...x}))},slot=q.slots[a.i],tx=q.slots[s.txn];
  switch(a.op){
   case "begin":if(s.txn!==-1||slot.phase!==0||slot.g>=2)return null;slot.phase=1;slot.g++;q.txn=a.i;break;
   case "init":if(!tx||tx.k>=2)return null;tx.k++;q.created++;break;
   case "commit":if(!tx||(tx.k!==2&&mut!=="partial"))return null;tx.phase=2;q.txn=-1;break;
   case "abort":if(!tx)return null;if(mut!=="leak")q.dropped+=tx.k;tx.k=0;tx.phase=0;q.txn=-1;break;
   case "destroy":if(slot.phase!==2)return null;q.dropped+=slot.k;slot.k=0;slot.phase=0;break;
   case "call":if(slot.phase!==2||(slot.g!==a.g&&mut!=="stale"))return null;break;
   default:throw Error("unknown");
  }return q;
 };
 const inv=s=>s.created-s.dropped===s.slots.reduce((n,x)=>n+x.k,0)&&s.slots.every(x=>x.k>=0&&x.k<=2&&x.g>=0&&x.g<=2&&(x.phase!==0||x.k===0)&&(x.phase!==2||x.k===2))&&s.slots.filter(x=>x.phase===1).length===(s.txn===-1?0:1)&&(s.txn===-1||s.slots[s.txn].phase===1);
 let states=0,accepted=0,denied=0,twoLive=0,partialAbort=0;
 const witnesses={partial:null,leak:null,stale:null},seen=new Set([JSON.stringify(initial)]),queue=[initial];
 for(let i=0;i<queue.length;i++){
  const s=queue[i];states++;assert(inv(s),"resource conservation or publication");
  if(s.slots.every(x=>x.phase===2))twoLive++;
  for(const a of actions){
   const q=transition(s,a);
   if(a.op==="call")assert(Boolean(q)===(s.slots[a.i].phase===2&&s.slots[a.i].g===a.g),"caller slot authentication");
   if(!q)denied++;else{
    accepted++;assert(inv(q),"transition invariant");
    if(a.op==="abort"&&s.slots[s.txn].k===1)partialAbort++;
    if(a.op==="commit")assert(q.created===s.created&&q.dropped===s.dropped,"commit must transfer rather than copy/drop");
    if(a.op==="destroy"||a.op==="abort")assert(q.dropped-s.dropped===(a.op==="abort"?s.slots[s.txn].k:s.slots[a.i].k),"exact cleanup");
    const k=JSON.stringify(q);if(!seen.has(k)){seen.add(k);queue.push(q);}
   }
   for(const m of Object.keys(witnesses))if(!witnesses[m]){
    const bad=transition(s,a,m);
    if(bad&&(!inv(bad)||(m==="stale"&&!q&&a.op==="call"&&a.g>0&&a.g<s.slots[a.i].g)))witnesses[m]={state:s,action:a,result:bad};
   }
  }
 }
 assert(twoLive>0&&partialAbort>0&&Object.values(witnesses).every(Boolean),"nonvacuous coverage");
 return {states,accepted,denied,twoLive,partialAbort,witnesses};
}
console.log(JSON.stringify(verifyInlineReturns()));
