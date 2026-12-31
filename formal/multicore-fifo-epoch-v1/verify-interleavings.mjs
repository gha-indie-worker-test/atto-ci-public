// Source-free atomic-transition model. Fixed 3 actors / 2 workers; no weak-memory or real thread execution claim.
function verify(mode="reference") {
 const counts={states:0,edges:0,parallel:0,cancelledActive:0}; 
 const N=3,W=2;
 const start={q:[0,1,2],owner:[-1,-1],phase:[0,0,0],wake:[0,0,0]}; // 0 queued,1 running,2 sleeping,3 stopping,4 retired
 const key=s=>JSON.stringify(s), seen=new Set([key(start)]), todo=[start];
 const req=(v,m)=>{if(!v)throw Error(m)};
 for(let i=0;i<todo.length;i++){
  const s=todo[i];counts.states++;
  const active=s.owner.filter(a=>a!==-1);
  req(new Set(active).size===active.length,"double owner");
  req(new Set(s.q).size===s.q.length,"duplicate queue");
  for(let a=0;a<N;a++){
   req(s.q.includes(a)===(s.phase[a]===0),"queue membership");
   req(active.includes(a)===(s.phase[a]===1||s.phase[a]===3),"physical claim mismatch");
   req(s.wake[a]===0||s.phase[a]===1,"stale wake");
  }
  if(active.length===W)counts.parallel++;
  if(s.phase.includes(3))counts.cancelledActive++;
  const add=f=>{const t=JSON.parse(key(s));f(t);counts.edges++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t)}};
  for(let w=0;w<W;w++){
   const a=s.owner[w];
   if(a===-1&&s.q.length) add(t=>{const a=t.q[0];if(mode!=="claim_keeps_queue")t.q.shift();t.owner[w]=a;t.phase[a]=1});
   if(a!==-1) {
    if(s.phase[a]===3) add(t=>{t.owner[w]=-1;t.phase[a]=4;t.wake[a]=0});
    if(s.phase[a]===1) {
     add(t=>{if(mode!=="early_requeue")t.owner[w]=-1;t.phase[a]=0;t.wake[a]=0;t.q.push(a)});
     add(t=>{t.owner[w]=-1;if(t.wake[a]&&mode!=="lost_wake"){t.phase[a]=0;t.q.push(a)}else t.phase[a]=2;t.wake[a]=0;req(!s.wake[a]||t.phase[a]===0,"lost wake")});
    }
   }
  }
  for(let a=0;a<N;a++){
   if(s.phase[a]===2) add(t=>{t.phase[a]=0;t.q.push(a)});
   if(s.phase[a]===1) add(t=>{t.wake[a]=1});
   if(s.phase[a]===0 && mode==="duplicate_wake")add(t=>t.q.push(a));
   if(s.phase[a]===0||s.phase[a]===2) add(t=>{t.q=t.q.filter(x=>x!==a);t.phase[a]=4});
   if(s.phase[a]===1) add(t=>{t.phase[a]=mode==="early_retire"?4:3;t.wake[a]=0});
  }
 }
 req(counts.parallel>0&&counts.cancelledActive>0,"coverage");return counts;
}
const result=verify();const mutants={};for(const [m,expected] of Object.entries({claim_keeps_queue:"queue membership",early_requeue:"physical claim mismatch",lost_wake:"lost wake",duplicate_wake:"duplicate queue",early_retire:"physical claim mismatch"})){try{verify(m);throw Error("survived "+m)}catch(e){if(!String(e.message).includes(expected))throw e;mutants[m]=expected}}console.log(JSON.stringify({result,mutants}));
