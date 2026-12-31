// Bounded fixed-tree path updates with local debt, reserved and active references.
// No ticket, FIFO, scheduler, concurrent execution or topology mutation model.
function verify(){
 const assert=(v,m)=>{if(!v)throw Error(m)},key=JSON.stringify,copy=x=>JSON.parse(key(x));
 const shapes=[{parent:[-1,0,1,2],cap:[3,3,2,2],owners:[0,2,3]},{parent:[-1,0,0,1,3],cap:[3,2,2,2,2],owners:[2,3,4]}],cost=[1,1,2];
 function walk(shape,mutant=""){
  const {parent,cap,owners}=shape,paths=owners.map(v=>{const p=[];for(;v>=0;v=parent[v])p.push(v);return p;});
  const init={sealed:parent.map(()=>false),debt:parent.map(()=>0),refs:[0,0,0]};
  // refs: 0 none, 1 reserved, 2 active, 3 two active refs.
  const ops=parent.map((_,v)=>({k:"seal",v}));
  for(let i=0;i<3;i++)for(const k of ["reserve","publish","cancel","finish"])ops.push({k,i});
  const queue=[init],seen=new Set([key(init)]);let transitions=0,denied=0;const coverage={internalReserve:0,ancestorDenied:0,partial:0,final:0,sealActive:0,sealRefund:0,isolated:0};
  for(let n=0;n<queue.length;n++)for(const op of ops){
   const s=queue[n],t=copy(s),i=op.i??0,path=paths[i];let ok=false;
   function delta(j,d){for(const v of paths[j])if(!(mutant==="skipAncestor"&&v===0))t.debt[v]+=d;}
   if(op.k==="reserve"&&!s.refs[i]&&path.every(v=>!s.sealed[v])){
    const fits=path.every(v=>s.debt[v]+cost[i]<=cap[v]);
    if(!fits&&s.debt[path[0]]+cost[i]<=cap[path[0]])coverage.ancestorDenied++;
    if(fits||mutant==="bypass"){
     t.refs[i]=1;delta(i,cost[i]);ok=true;
     if(parent.includes(owners[i]))coverage.internalReserve++;
    }
   }
   if(op.k==="publish"&&s.refs[i]===1&&path.every(v=>!s.sealed[v])){t.refs[i]=3;ok=true;}
   if(op.k==="cancel"&&s.refs[i]===1){t.refs[i]=0;delta(i,-cost[i]);ok=true;}
   if(op.k==="finish"&&s.refs[i]>=2){
    t.refs[i]=s.refs[i]===3?2:0;ok=true;
    if(t.refs[i]){coverage.partial++;if(mutant==="earlyRefund")delta(i,-cost[i]);}
    else{coverage.final++;delta(i,-cost[i]);}
   }
   if(op.k==="seal"&&!s.sealed[op.v]){
    function descendant(v){for(;v>=0;v=parent[v])if(v===op.v)return true;return false;}
    for(let v=0;v<parent.length;v++)if(descendant(v)||mutant==="sealSibling")t.sealed[v]=true;
    for(let j=0;j<3;j++)if(paths[j].includes(op.v)){
     if(t.refs[j]===1){t.refs[j]=0;delta(j,-cost[j]);coverage.sealRefund++;}
     else if(t.refs[j]>=2)coverage.sealActive++;
    }else{assert(t.refs[j]===s.refs[j],"sibling refs");coverage.isolated++;}
    assert(t.sealed.every((x,v)=>descendant(v)||x===s.sealed[v]),"sibling seal");ok=true;
   }
   if(!ok){denied++;assert(key(t)===key(s),"denial atomicity");}
   for(let v=0;v<parent.length;v++){
    const direct=owners.reduce((sum,o,j)=>sum+(o===v&&t.refs[j]?cost[j]:0),0);
    const child=parent.reduce((sum,p,j)=>sum+(p===v?t.debt[j]:0),0);
    assert(t.debt[v]===direct+child,"node conservation");
    assert(t.debt[v]>=0&&t.debt[v]<=cap[v],"node quota");
    assert(!s.sealed[v]||t.sealed[v],"monotonic seal");
    assert(parent[v]<0||!t.sealed[parent[v]]||t.sealed[v],"seal propagation");
   }
   assert(t.refs.every((r,j)=>r!==1||paths[j].every(v=>!t.sealed[v])),"sealed reservation");
   transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
  }
  return {states:seen.size,transitions,denied,coverage};
 }
 const positive=shapes.map(s=>walk(s)),controls={};
 for(const [m,w] of [["skipAncestor","node conservation"],["bypass","node quota"],["earlyRefund","node conservation"],["sealSibling","sibling seal"]]){
  let got;try{walk(shapes[1],m)}catch(e){got=e.message}assert(got===w,m+": "+got);controls[m]=got;
 }
 return {scope:"FIXED_TREE_PATH_REFERENCE",shapes,positive,controls};
}
console.log(JSON.stringify(verify(),null,2));
