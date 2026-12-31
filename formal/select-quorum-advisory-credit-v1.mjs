// MODEL_ONLY: bounded atomic transitions, two single-slot channels and two one-shot receipts. No scheduler fairness, weak memory or concrete refinement claim.
function verifyQuorumReceipt(){
 const init={mask:0,closed:0,fault:0,watches:[0,0],credits:0,consumed:0};
 const ev=["offer0","offer1","read0","read1","close0","close1","fault0","fault1","attach0","attach1","cancel0","cancel1","publish0","publish1","commit"];
 const ready=s=>s.mask===3||((s.closed&~s.mask)!==0)||((s.fault&~s.mask)!==0);
 // Two channels, quorum two, one slot each. Two watchers share a two-arm budget.
 function step(s,e,m){let n={...s,watches:[...s.watches]},i=Number(e.slice(-1)),bit=1<<i;
  if(e.startsWith("offer")&&!(s.closed&bit)&&!(s.mask&bit))n.mask|=bit;
  if(e.startsWith("read")&&(s.mask&bit)){n.mask&=~bit;n.consumed++;}
  if(e.startsWith("close"))n.closed|=bit;
  if(e.startsWith("fault")){n.closed|=bit;n.fault|=bit;}
  if(e==="commit"&&s.mask===3){n.mask=0;n.consumed+=2;}
  if(e.startsWith("attach")&&s.watches[i]===0){
   if(ready(s)&&m!=="lost-initial-check")n.watches[i]=2;
   else if(s.credits===0||m==="overbook"){n.watches[i]=1;n.credits+=2;}
  }
  if(e.startsWith("cancel")&&s.watches[i]===1){n.watches[i]=4;if(m!=="leak-cancel")n.credits-=2;}
  if(e.startsWith("publish")&&s.watches[i]===2)n.watches[i]=3;
  if(!e.startsWith("attach")&&m!=="lost-notify"){
   for(let j=0;j<2;j++)if(n.watches[j]===1&&ready(n)){n.watches[j]=2;n.credits-=2;if(m==="consume-wake")n.mask=0;}
  }
  return n;
 }
 function invariant(s,n,e){const ok=(c,m)=>{if(!c)throw Error(m);};
  ok(n.credits===2*n.watches.filter(x=>x===1).length&&n.credits<=2,"quota conservation");
  ok(!ready(n)||!n.watches.includes(1),"lost ready notification");
  if(e.startsWith("attach")||e.startsWith("publish")||e.startsWith("cancel"))ok(n.mask===s.mask&&n.consumed===s.consumed,"advisory operation consumes");
  if(e.startsWith("offer"))ok((n.mask&s.mask)===s.mask,"readiness consumes on producer");
  if(e.startsWith("close")||e.startsWith("fault"))ok(n.mask===s.mask,"closure consumes");
  for(let i=0;i<2;i++)if(s.watches[i]===4)ok(n.watches[i]===4,"cancelled receipt revived");
 }
 function explore(m){let q=[{s:init,p:[]}],seen=new Set([JSON.stringify(init)]),edges=0;for(let k=0;k<q.length;k++){let {s,p}=q[k];for(let e of ev){let n=step(s,e,m);n.consumed=0;s={...s,consumed:0};edges++;try{invariant(s,n,e)}catch(err){return {failure:err.message,path:[...p,e]}}let key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push({s:n,p:[...p,e]})}}}return {states:q.length,edges}}
 let baseline=explore("none");if(baseline.failure)throw Error(JSON.stringify(baseline));let mutations={};for(let m of ["lost-initial-check","overbook","leak-cancel","lost-notify","consume-wake"]){let r=explore(m);if(!r.failure)throw Error("undetected "+m);mutations[m]=r;}return {baseline,mutations};
}
console.log(JSON.stringify(verifyQuorumReceipt(),null,2));
