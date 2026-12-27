// Finite lexical child admission, rollback, cancellation and pin debt model.
function verify(){
 const N=3,P=2,initial={phase:[0,0,0],parent:[-1,-1,-1],debt:[0,0,0],pins:[0,0,0],retired:[false,false,false],reclaimed:[false,false,false],pending:-1,child:-1};
 // phase 0 never admitted, 1 active, 2 cancelled, 3 exited. Single pending admission.
 const clone=s=>JSON.parse(JSON.stringify(s)),key=JSON.stringify,assert=(x,m)=>{if(!x)throw Error(m)};
 const active=(s,i)=>s.phase[i]===1||s.phase[i]===2;
 function sealed(s,i){for(let j=i;j!==-1;j=s.parent[j])if(s.phase[j]!==1)return true;return false}
 const actions=[];for(let i=0;i<N;i++){for(const op of ["root","cancel","exit","pin","unpin","retire"])actions.push({op,i});for(let j=i+1;j<N;j++)actions.push({op:"reserve",i,j});}actions.push({op:"commit"},{op:"rollback"});
 function step(s,a,mut=""){
  const n=clone(s),i=a.i,j=a.j;
  switch(a.op){
  case "root":if(s.phase[i]!==0||s.retired[i]||s.child===i)return null;n.phase[i]=1;break;
  case "reserve":if(s.pending!==-1||!active(s,i)||(sealed(s,i)&&mut!=="ignore-ancestor")||s.retired[i]||s.phase[j]!==0||s.retired[j])return null;n.pending=i;n.child=j;n.debt[i]++;break;
  case "commit":if(s.pending===-1||s.phase[s.child]!==0||s.retired[s.child])return null;n.phase[s.child]=1;n.parent[s.child]=s.pending;n.pending=n.child=-1;break;
  case "rollback":if(s.pending===-1)return null;if(mut!=="leak-rollback")n.debt[s.pending]--;n.pending=n.child=-1;break;
  case "cancel":if(s.phase[i]!==1)return null;n.phase[i]=2;break;
  case "exit":if(!active(s,i)||(s.debt[i]!==0&&mut!=="early-exit"))return null;n.phase[i]=3;if(s.parent[i]!==-1){n.debt[s.parent[i]]--;n.parent[i]=-1;}break;
  case "pin":if(!active(s,i)||(sealed(s,i)&&mut!=="ignore-ancestor")||s.retired[i]||s.pins[i]===P)return null;n.pins[i]++;break;
  case "unpin":if(!s.pins[i])return null;n.pins[i]--;break;
  case "retire":if(s.retired[i])return null;n.retired[i]=true;break;
  default:return null;
  }
  for(let k=0;k<N;k++)if(n.retired[k]&&!active(n,k)&&(n.pins[k]===0||mut==="ignore-pin")&&n.debt[k]===0)n.reclaimed[k]=true;
  return n;
 }
 const q=[initial],seen=new Set([key(initial)]),mutants={"ignore-ancestor":0,"leak-rollback":0,"early-exit":0,"ignore-pin":0};let checks=0,accepted=0,debtChecks=0,retirementChecks=0,rollback=0;
 for(let ix=0;ix<q.length;ix++){const s=q[ix];for(const a of actions){checks++;const n=step(s,a);if(n){accepted++;
 for(let k=0;k<N;k++){const children=n.parent.filter(p=>p===k).length+(n.pending===k?1:0);assert(n.debt[k]===children,"debt");debtChecks++;assert(!children||active(n,k),"parent exit");assert(n.pins[k]>=0&&n.pins[k]<=P,"pin");assert(n.reclaimed[k]===(n.retired[k]&&!active(n,k)&&n.pins[k]===0&&n.debt[k]===0),"reclaim");retirementChecks++;assert(!s.reclaimed[k]||n.reclaimed[k],"reclaim monotonic");}
 if(a.op==="rollback")rollback++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;}}
 assert(Object.values(mutants).every(x=>x>0),"negative controls");
 return {states:seen.size,checks,accepted,debtChecks,retirementChecks,rollback,mutants,scope:"3 arenas, at most 2 pins per arena, 1 in-flight child reservation, no restart, atomic abstract transitions; not production refinement"};
}
console.log(JSON.stringify(verify()));
