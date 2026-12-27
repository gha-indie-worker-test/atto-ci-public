// Bounded prepare/publish/rollback frame accounting model.
function verify(){
 const init={depth:1,bytes:8,pending:0,retained:false,retired:false,root:42};const key=JSON.stringify,check=(x,m)=>{if(!x)throw Error(m)};
 const actions=["retain-handle","prepare","reject-prefix","alloc-fail","publish","metadata-fail","metadata-commit","pop","retire"];
 function step(s,a,m=""){
  const n={...s};
  switch(a){
   case "retain-handle":if(s.retained)return null;n.retained=true;break;
   case "prepare":if(s.retired||s.pending||s.depth===3)return null;n.pending=1;if(m==="early-charge")n.bytes+=8;break;
   case "reject-prefix":if(s.retired||s.pending||s.depth===3)return null;if(m==="invalid-prefix-charge")n.bytes+=8;break;
   case "alloc-fail":if(s.pending!==1)return null;n.pending=0;break;
   case "publish":if(s.pending!==1)return null;n.pending=2;n.depth++;n.bytes+=8;break;
   case "metadata-fail":if(s.pending!==2)return null;n.pending=0;n.depth--;n.bytes-=8;if(m==="cancel-parent"){n.depth=0;n.bytes=0;n.root=0;}break;
   case "metadata-commit":if(s.pending!==2)return null;n.pending=0;break;
   case "pop":if(s.retired||s.pending||s.depth<=1)return null;n.depth--;n.bytes-=8;break;
   case "retire":if(s.retired||s.pending)return null;n.retired=true;n.depth=0;n.bytes=0;n.root=0;break;
   default:return null;
  }return n;
 }
 const q=[init],seen=new Set([key(init)]),mutants={"early-charge":0,"invalid-prefix-charge":0,"cancel-parent":0};let checks=0,accepted=0,rollback=0,retire=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(const a of actions){checks++;const n=step(s,a);if(n){accepted++;check(n.bytes===8*n.depth,"charge");check(n.retired?n.depth===0&&n.root===0:n.depth>=1&&n.root===42,"root preservation");if(a==="metadata-fail"){rollback++;check(n.depth===s.depth-1&&n.root===s.root,"child-only refund");}if(a==="retire"){retire++;check(n.bytes===0,"retirement");}const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;}}
 check(Object.values(mutants).every(x=>x>0),"mutants");
 return {states:seen.size,checks,accepted,rollback,retire,mutants,scope:"one root and two children, serialized prepare/publish/metadata phases; no JVM allocation failure injection or GC reachability proof"};
}
console.log(JSON.stringify(verify()));
