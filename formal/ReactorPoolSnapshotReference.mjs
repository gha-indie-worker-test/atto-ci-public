// Finite abstract snapshot atomicity proof: one reserve and one refund,
// two independent observers. 0/1 encodes empty/full charge per pool,
// not a proof of concrete lock implementation, weak memory or liveness.
function explore(mode='atomic') {
 const start={phase:0,used:[0,0,0],readers:[{p:0,values:[]},{p:0,values:[]}]};
 const full=[1,1,1],empty=[0,0,0],key=s=>JSON.stringify(s),clone=s=>JSON.parse(key(s));
 const equal=(a,b)=>key(a)===key(b);
 const seen=new Set(),todo=[start];let edges=0,complete=0,emptyReads=0,fullReads=0;
 while(todo.length){const s=todo.pop(),k=key(s);if(seen.has(k))continue;seen.add(k);
  if(s.phase===(mode==='split-write'?6:2)&&s.readers.every(r=>r.p===2))complete++;
  for(let i=-1;i<2;i++){
   const t=clone(s);
   if(i===-1){
    if(mode==='split-write'){if(t.phase===6)continue; t.used[t.phase%3]=t.phase<3?1:0;t.phase++;}
    else{if(t.phase===2)continue;t.used=t.phase===0?[...full]:[...empty];t.phase++;}
   }else{
    const r=t.readers[i];
    if(r.p===2)continue;
    if(r.p===0){r.p=1;}
    else if(mode==='split-read'&&r.values.length<3){r.values.push(t.used[r.values.length]);if(r.values.length===3)r.p=2;}
    else{r.values=[...t.used];r.p=2;}
    if(r.p===2){if(equal(r.values,empty))emptyReads++;else if(equal(r.values,full))fullReads++;else throw Error('torn snapshot');}
   }
   edges++;if(!seen.has(key(t)))todo.push(t);
  }
 }
 if(!complete||!emptyReads||!fullReads)throw Error('vacuous');
 return {states:seen.size,transitions:edges,complete,emptyReads,fullReads};
}
const result=explore(),negative=[];
for(const mode of ['split-write','split-read']){
 let err;try{explore(mode)}catch(e){err=e.message}
 if(err!=='torn snapshot')throw Error('mutation not detected');
 negative.push([mode,err]);
}
console.log(JSON.stringify({result,negative}));
