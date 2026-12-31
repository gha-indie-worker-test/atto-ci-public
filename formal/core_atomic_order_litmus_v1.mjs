// Abstract SC enumeration versus graph oracle; RA fragment with exactly one noninitial release write per cell.
// No RMWs, fences, mixed SC/RA, release sequences, compiler refinement or full C++/JS/LLVM memory-model claim.
function litmus(){
 const cases=[
 {name:"IRIW",threads:[["Wx"],["Wy"],["Rx","Ry"],["Sy","Sx"]],events:{Wx:["W","x"],Wy:["W","y"],Rx:["R","x"],Ry:["R","y"],Sy:["R","y"],Sx:["R","x"]},forbidden:"1010",ra:true},
 {name:"message_passing",threads:[["Wx","Wy"],["Ry","Rx"]],events:{Wx:["W","x"],Wy:["W","y"],Ry:["R","y"],Rx:["R","x"]},forbidden:"10",ra:false},
 {name:"store_buffering",threads:[["Wx","Ry"],["Wy","Rx"]],events:{Wx:["W","x"],Wy:["W","y"],Ry:["R","y"],Rx:["R","x"]},forbidden:"00",ra:true}
 ];
 function graph(c,outcome,mode,mutant="none"){
  const names=c.threads.flat(),reads=names.filter(n=>c.events[n][0]==="R"),writes=Object.fromEntries(names.filter(n=>c.events[n][0]==="W").map(n=>[c.events[n][1],n]));
  const hb=Object.fromEntries(names.map(n=>[n,new Set()]));
  const add=(a,b)=>hb[a].add(b);
  if(mutant!=="omit_po")for(const t of c.threads)for(let i=1;i<t.length;i++)add(t[i-1],t[i]);
  reads.forEach((r,i)=>{
   const w=writes[c.events[r][1]];
   if(outcome[i]==="1" && (mode==="SC"||mutant!=="omit_sw"))add(w,r);
   if(mode==="SC"&&outcome[i]==="0"&&mutant!=="omit_fr")add(r,w);
  });
  for(const k of names)for(const i of names)if(hb[i].has(k))for(const j of hb[k])hb[i].add(j);
  if(names.some(n=>hb[n].has(n)))return false;
  if(mode==="RA"){
    // Single noninitial write per cell, all writes release and reads acquire.
    // Check the per-location read/write and read/read coherence fragment.
    for(let i=0;i<reads.length;i++){
      const r=reads[i],w=writes[c.events[r][1]];
      if(outcome[i]==="0"&&hb[w].has(r))return false;
      if(outcome[i]==="1"&&hb[r].has(w))return false;
      for(let j=0;j<reads.length;j++)if(c.events[r][1]===c.events[reads[j]][1]&&outcome[i]==="1"&&outcome[j]==="0"&&hb[r].has(reads[j]))return false;
    }
  }
  return true;
 }
 function scEnumerate(c){
   const names=c.threads.flat(),reads=names.filter(n=>c.events[n][0]==="R"),orders=new Set();let count=0;
   function dfs(pc,mem,obs){
     if(pc.every((p,i)=>p===c.threads[i].length)){count++;orders.add(reads.map(r=>obs[r]).join(""));return;}
     for(let i=0;i<pc.length;i++){
       if(pc[i]===c.threads[i].length)continue;
       const id=c.threads[i][pc[i]],[kind,loc]=c.events[id],np=[...pc];np[i]++;
       if(kind==="W")dfs(np,{...mem,[loc]:1},obs);
       else dfs(np,mem,{...obs,[id]:mem[loc]});
     }
   }
   dfs(c.threads.map(()=>0),{x:0,y:0},{});return {orders,count};
 }
 const result=[];
 for(const c of cases){
   const {orders,count}=scEnumerate(c);const nr=c.threads.flat().filter(n=>c.events[n][0]==="R").length;
   let sc=0,ra=0;
   for(let v=0;v<2**nr;v++){
     const out=v.toString(2).padStart(nr,"0");
     const g=graph(c,out,"SC");if(g!==orders.has(out))throw Error("SC graph/schedule mismatch "+c.name+out);
     sc+=Number(g);ra+=Number(graph(c,out,"RA"));
   }
   if(orders.has(c.forbidden)||graph(c,c.forbidden,"RA")!==c.ra)throw Error("litmus oracle mismatch "+c.name);
   result.push({name:c.name,schedules:count,outcomes:2**nr,scAllowed:sc,raFragmentAllowed:ra,forbidden:c.forbidden});
 }
 const controls=[
  graph(cases[0],cases[0].forbidden,"SC","omit_po"),
  graph(cases[2],cases[2].forbidden,"SC","omit_fr"),
  graph(cases[1],cases[1].forbidden,"RA","omit_sw")
 ];
 if(!controls.every(Boolean))throw Error("negative control survived");
 return {results:result,controlsDetected:controls.length,scope:"SC exhaustive schedules and restricted release/acquire coherence fragment; not full language or hardware model"};
}
console.log(JSON.stringify(litmus()));
