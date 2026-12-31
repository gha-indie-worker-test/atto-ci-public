// Bounded local host model, independent of Java implementation.
function slotModel(){
 const init={current:0,nextSlot:1,gen:0,slots:[[0,0],[0,0],[0,0]],issued:0};
 const key=s=>JSON.stringify(s);
 const replace=(a,i,v)=>a.map((x,j)=>i===j?v:x);
 function edges(s,mut="none"){
  let r=[];
  const add=(event,t,ref=-1)=>r.push({event,t,ref});
  if(s.current===0&&s.nextSlot<=2){let i=s.nextSlot;add("resolve",{...s,current:i,nextSlot:i+1,issued:s.issued|(1<<i)},i);}
  for(let i=1;i<=2;i++)if((s.issued&(1<<i))!==0){
   const [phase,g]=s.slots[i],registered=s.current===i;
   if(registered&&phase===0&&(g===0||mut==="discardHistory"))add("discard",{...s,current:0},i);
   if((registered||mut==="unregistered")&&phase===0&&s.gen<3)add("reserve",{...s,gen:s.gen+1,slots:replace(s.slots,i,[1,s.gen+1])},i);
   if(registered&&phase===1){add("abort",{...s,slots:replace(s.slots,i,[0,g])},i);add("publish",{...s,slots:replace(s.slots,i,[2,g])},i);}
   if(registered&&phase===2)add("retire",{...s,slots:replace(s.slots,i,[0,g])},i);
   if(registered||mut==="staleObserve")add("observe",s,i);
  }
  return r;
 }
 function invariant(s){
   return s.slots.every(([p,g],i)=>i===0||(i===s.current||(p===0&&g===0)))&&
   s.slots.every(([p,g])=>g<=s.gen&&(p===0||g>0));
 }
 function valid(s,{event,t,ref}){
   if(!invariant(t)||t.gen<s.gen)return false;
   if(event==="observe"||event==="reserve"||event==="discard")if(s.current!==ref)return false;
   if(event==="discard"&&s.slots[ref][1]!==0)return false;
   if(event==="reserve"&&(t.gen!==s.gen+1||t.slots[ref][1]!==t.gen))return false;
   return true;
 }
 const seen=new Set([key(init)]),queue=[init],muts={unregistered:0,discardHistory:0,staleObserve:0};let transitions=0;
 for(let i=0;i<queue.length;i++){let s=queue[i];if(!invariant(s))throw Error("invalid state");
  for(let e of edges(s)){if(!valid(s,e))throw Error("invalid transition "+e.event);transitions++;let k=key(e.t);if(!seen.has(k)){seen.add(k);queue.push(e.t);}}
  for(let m of Object.keys(muts))for(let e of edges(s,m))if(!valid(s,e))muts[m]++;
 }
 for(let [m,n] of Object.entries(muts))if(!n)throw Error("missing mutation witness "+m);
 return {states:seen.size,transitions,mutationWitnesses:muts};
}
console.log(JSON.stringify(slotModel(),null,2));
