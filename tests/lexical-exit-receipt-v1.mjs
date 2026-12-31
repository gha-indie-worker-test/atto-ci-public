// Bounded exit receipt ordering reference.
function verify(){
 const initial={active:true,sealed:false,parentActive:true,debt:1,refunds:0,lock:false,pc:[0,0],parentExited:false};
 const key=JSON.stringify,assert=(x,m)=>{if(!x)throw Error(m)};
 // Two exit callers, one parent exit. pc0 enter, pc1 refund, pc2 publish, pc3 return, pc4 done.
 function step(s,a,mut=""){
  const n=JSON.parse(key(s));
  if(a===2){if(!s.parentActive||s.debt!==0)return null;n.parentActive=false;n.parentExited=true;return n;}
  const p=s.pc[a];
  if(p===0){if(s.lock)return null;if(!s.active){n.pc[a]=4;return n;}n.lock=true;n.sealed=true;n.pc[a]=1;if(mut==="early-publication"){n.active=false;n.lock=false;}return n;}
  if(p===1){if(!s.parentActive||s.debt!==1)return null;n.debt--;n.refunds++;n.pc[a]=2;return n;}
  if(p===2){n.active=false;n.lock=false;n.pc[a]=3;return n;}
  if(p===3){n.pc[a]=4;return n;}
  return null;
 }
 const q=[initial],seen=new Set([key(initial)]);let checks=0,accepted=0,receipts=0,lockBlocks=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(let a=0;a<3;a++){checks++;const n=step(s,a);if(!n){if(a<2&&s.pc[a]===0&&s.lock)lockBlocks++;continue;}accepted++;
 assert(n.debt+n.refunds===1&&n.refunds<=1,"exact refund");
 assert(n.active||n.debt===0,"published exit before refund");
 assert(n.parentActive||n.debt===0,"parent exit before refund");
 if(a<2&&n.pc[a]===4){receipts++;assert(n.debt===0&&!n.active,"successful exit receipt before refund");}
 const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 }
 // Concrete adversarial schedule: first exit drops gate early, duplicate returns while debt is outstanding.
 const bad1=step(initial,0,"early-publication"),bad2=step(bad1,1,"early-publication");
 assert(bad2.pc[1]===4&&bad2.debt===1,"mutant not detected");
 return {states:seen.size,checks,accepted,receipts,lockBlocks,negativeWitness:bad2,scope:"two exit callers, one child debt, one parent exit, serialized atomic phases; not runtime refinement"};
}
console.log(JSON.stringify(verify()));
