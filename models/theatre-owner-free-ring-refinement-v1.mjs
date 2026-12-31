// Bounded representation refinement: circular free-index FIFO versus abstract FIFO.
// Capacities 1..4, per-slot generation limit 2, serialized reserve/release only.
// Inactive ring cells are ignored; no concurrency or compiler refinement claim.
const key=JSON.stringify,clone=x=>JSON.parse(key(x));
function explore(n,fault=""){
 const init={cells:Array.from({length:n},(_,i)=>i),head:0,tail:0,count:n,g:Array(n).fill(0),live:Array(n).fill(false),q:Array.from({length:n},(_,i)=>i)};
 const norm=s=>key({...s,cells:s.cells.map((x,i)=>Array.from({length:s.count},(_,j)=>(s.head+j)%n).includes(i)?x:-1)});
 const seen=new Set([norm(init)]),todo=[init];let edges=0,denied=0;const witnesses=new Set();
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const ops=[{k:"reserve"},...Array.from({length:n},(_,i)=>[1,2].map(g=>({k:"release",i,g}))).flat()];
 const advance=i=>fault==="mask"?(i+1)&(n-1):(i+1)%n;
 for(let j=0;j<todo.length;j++)for(const o of ops){
  const s=todo[j],t=clone(s);edges++;
  let a=false,b=false;
  if(o.k==="reserve"){
   if(t.q.length){const i=t.q.shift();t.g[i]++;t.live[i]=true;a=i;}
   if(s.count){const i=s.cells[s.head];b=i;t.head=advance(s.head);t.count--;}
  }else{
   const {i,g}=o;
   if(s.live[i]&&s.g[i]===g){
    a=true;b=true;t.live[i]=false;
    if(g<2)t.q.push(i);
    if(g<2||fault==="exhausted"){t.cells[s.tail]=i;t.tail=advance(s.tail);t.count++;}
   }else if(fault==="stale"&&s.live[i]){b=true;}
  }
  assert(a===b,"result mismatch");
  assert(t.count>=0&&t.count<=n&&t.count===t.q.length,"count mismatch");
  assert(t.tail===(t.head+t.count)%n,"cursor mismatch");
  const actual=Array.from({length:t.count},(_,i)=>t.cells[(t.head+i)%n]);
  assert(key(actual)===key(t.q),"FIFO mismatch");
  assert(new Set(actual).size===actual.length,"duplicate free slot");
  for(let i=0;i<n;i++)assert(actual.includes(i)===(!t.live[i]&&t.g[i]<2),"free conservation");
  if(a===false){denied++;assert(norm(s)===norm(t),"denied mutation");}
  if(o.k==="reserve"&&a!==false&&s.head===n-1)witnesses.add("head-wrap");
  if(o.k==="release"&&a&&o.g<2&&s.tail===n-1)witnesses.add("tail-wrap");
  if(t.g.every(g=>g===2)&&t.live.every(x=>!x))witnesses.add("all-exhausted");
  if(o.k==="release"&&!a&&s.live[o.i]&&s.g[o.i]!==o.g)witnesses.add("stale-denied");
  const k=norm(t);if(!seen.has(k)){seen.add(k);todo.push(t)}
 }
 assert(witnesses.size===4,"coverage");
 return {capacity:n,states:seen.size,edges,denied,witnesses:[...witnesses].sort()};
}
const positive=[1,2,3,4].map(n=>explore(n)),negative={};
for(const [fault,expected] of Object.entries({mask:"cursor mismatch",exhausted:"count mismatch",stale:"result mismatch"})){
 let actual="";try{explore(3,fault)}catch(e){actual=e.message}
 if(actual!==expected)throw Error(fault+": "+actual);negative[fault]=actual;
}
console.log(JSON.stringify({positive,negative,scope:"bounded serialized ring cursor refinement"}));
