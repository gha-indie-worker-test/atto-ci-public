// Serialized bounded free-index ledger: 3 slots, terminal generation 3.
// No weak-memory, production refinement or unbounded liveness claim.
function run(mode){
 const cap=3,max=3,start={g:[0,0,0],p:["F","F","F"],free:[2,1,0],ready:[],active:-1,sealed:false};
 const q=[{s:start,path:[]}],seen=new Set([JSON.stringify(start)]);let edges=0,exhaust=0;
 for(let i=0;i<q.length;i++){
  const {s,path}=q[i];if(s.g.some(x=>x===max))exhaust++;
  const actions=[["seal"],["reserve"],["run"],["return"]];
  for(let k=0;k<cap;k++)for(const op of ["cancel","complete"])actions.push([op,k]);
  for(const a of actions){
   const n=JSON.parse(JSON.stringify(s)),[op,k]=a;let accepted=false;
   function release(j){n.p[j]="F";if(n.g[j]!==max||mode==="reuse-exhausted")n.free.push(j);if(mode==="duplicate-credit"&&n.g[j]!==max)n.free.push(j)}
   if(op==="seal"){n.sealed=true;accepted=true}
   if(op==="reserve"&&!n.sealed&&n.free.length){const j=mode==="missing-pop"?n.free.at(-1):n.free.pop();n.g[j]++;n.p[j]="R";accepted=true}
   if(op==="cancel"&&n.p[k]==="R"){release(k);accepted=true}
   if(op==="complete"&&n.p[k]==="R"){n.p[k]="Q";n.ready.push(k);accepted=true}
   if(op==="run"&&n.active===-1&&n.ready.length){n.active=n.ready.shift();n.p[n.active]="A";if(mode==="release-active")n.free.push(n.active);accepted=true}
   if(op==="return"&&n.active!==-1){release(n.active);n.active=-1;accepted=true}
   if(!accepted)continue;edges++;
   const freeOK=new Set(n.free).size===n.free.length&&n.p.every((p,j)=>n.free.includes(j)===(p==="F"&&n.g[j]<max));
   const readyOK=new Set(n.ready).size===n.ready.length&&n.p.every((p,j)=>n.ready.includes(j)===(p==="Q")&&(n.active===j)===(p==="A"));
   const genOK=n.g.every((g,j)=>g>=s.g[j]&&g<=max);
   if(!freeOK||!readyOK||!genOK)return {mode,states:seen.size,edges,witness:[...path,a]};
   const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push({s:n,path:[...path,a]})}
  }
 }
 return {mode,states:seen.size,edges,exhaust,witness:null}
}
const results=["correct","reuse-exhausted","duplicate-credit","missing-pop","release-active"].map(run);
if(results[0].witness||!results[0].exhaust||results.slice(1).some(x=>!x.witness))throw Error("free index reference failed");
console.log(JSON.stringify(results));
console.log("ATTO_OWNER_FREE_INDEX_MODEL_PASS mutants=4");
