// HOST_ONLY: bounded atomic sequential transition reference; not a concurrent allocator or guest proof.
function check(){
 const N=2, MAX=3, CAP=1, PROCESS=2;
 const init={active:[true,true],slots:Array.from({length:N},()=>({phase:"free",owner:-1,to:-1,gen:0,pin:0})),charge:[0,0],physical:0};
 const clone=s=>JSON.parse(JSON.stringify(s));
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 const access=(s,i,actor,gen)=>{const v=s.slots[i];return s.active[actor]&&v.phase==="live"&&v.owner===actor&&v.gen===gen};
 function step(s,op,i,a){
  const n=clone(s),v=n.slots[i],b=1-a;
  switch(op){
   case "alloc":if(!n.active[a]||v.phase!=="free"||v.gen>=MAX||n.charge[a]>=CAP||n.physical>=PROCESS)return null;Object.assign(v,{phase:"live",owner:a,gen:v.gen+1});n.charge[a]++;n.physical++;break;
   case "pin":if(!access(s,i,a,v.gen)||v.pin)return null;v.pin=1;break;
   case "unpin":if(v.owner!==a||!v.pin)return null;v.pin=0;break;
   case "prepare":if(!access(s,i,a,v.gen)||!n.active[b]||v.pin||v.gen>=MAX||n.charge[b]>=CAP)return null;v.phase="escrow";v.to=b;n.charge[b]++;break;
   case "abort":if(v.phase!=="escrow"||v.owner!==a)return null;n.charge[v.to]--;v.to=-1;v.phase=n.active[a]?"live":"retiring";break;
   case "commit":if(v.phase!=="escrow"||v.owner!==a||!n.active[a]||!n.active[b])return null;n.charge[a]--;v.owner=b;v.to=-1;v.gen++;v.phase="live";break;
   case "drop":if(!access(s,i,a,v.gen))return null;v.phase="retiring";break;
   case "stop":if(!n.active[a])return null;n.active[a]=false;for(const w of n.slots){if(w.phase==="escrow"&&(w.owner===a||w.to===a)){n.charge[w.to]--;w.to=-1;w.phase=w.owner===a?"retiring":"live"}if(w.phase==="live"&&w.owner===a)w.phase="retiring"}break;
   case "scrub":if(v.owner!==a||v.phase!=="retiring"||v.pin)return null;v.phase="scrubbed";break;
   case "release":if(v.owner!==a||v.phase!=="scrubbed"||v.pin)return null;n.charge[a]--;n.physical--;v.owner=-1;v.phase=v.gen===MAX?"retired":"free";break;
   default:throw Error(op)
  }return n;
 }
 function invariant(s){
  const logical=[0,0];let physical=0;
  for(let i=0;i<N;i++){const v=s.slots[i],occupied=!["free","retired"].includes(v.phase);
   assert(v.gen>=0&&v.gen<=MAX,"generation range");assert(v.phase!=="retired"||v.gen===MAX,"generation retirement");
   if(occupied){assert(v.owner===0||v.owner===1,"owner");logical[v.owner]++;physical++;}else assert(v.owner===-1&&v.pin===0,"free slot still owned/pinned");
   if(v.phase==="escrow"){assert(v.to===1-v.owner&&s.active[v.owner]&&s.active[v.to]&&!v.pin,"escrow");logical[v.to]++}else assert(v.to===-1,"orphan reserve");
   assert(v.phase!=="live"||s.active[v.owner],"stopped owner live");
   assert(v.phase!=="scrubbed"||!v.pin,"scrub pinned");
   for(let a=0;a<2;a++)for(let g=0;g<=MAX;g++)if(access(s,i,a,g))assert(a===v.owner&&g===v.gen&&v.phase==="live","invalid access");
  }
  assert(logical.every((x,a)=>x===s.charge[a]&&x<=CAP&&x>=0),"logical conservation");
  assert(physical===s.physical&&physical<=PROCESS&&physical>=0,"physical conservation");
 }
 const ops=["alloc","pin","unpin","prepare","abort","commit","drop","stop","scrub","release"];
 const key=JSON.stringify,seen=new Set([key(init)]),queue=[init],counts={};let edges=0,rejections=0;
 for(let cursor=0;cursor<queue.length;cursor++){const s=queue[cursor];invariant(s);for(const op of ops)for(let i=0;i<(op==="stop"?1:N);i++)for(let a=0;a<2;a++){const before=key(s),n=step(s,op,i,a);assert(key(s)===before,"input mutated");if(!n){rejections++;continue}invariant(n);edges++;counts[op]=(counts[op]||0)+1;const v=s.slots[i],w=n.slots[i];if(op==="commit"){assert(!access(n,i,a,v.gen)&&access(n,i,1-a,w.gen),"transfer authority");assert(n.physical===s.physical,"transfer copied backing")}if(op==="abort")assert(w.gen===v.gen&&w.owner===a,"abort changes owner");if(op==="release")assert(v.phase==="scrubbed"&&!v.pin,"early refund");const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n)}}}
 for(const op of ops)assert(counts[op]>0,"uncovered "+op);
 const run=(s,op,i,a)=>{const n=step(s,op,i,a);assert(n!==null,"expected "+op);return n};
 let s=run(init,"alloc",0,0);const original=s.slots[0].gen;s=run(s,"prepare",0,0);s=run(s,"commit",0,0);s=run(s,"prepare",0,1);s=run(s,"commit",0,1);assert(!access(s,0,0,original),"transfer back ABA");s=run(s,"pin",0,0);s=run(s,"stop",0,0);assert(step(s,"scrub",0,0)===null&&step(s,"release",0,0)===null,"pinned STOP");s=run(s,"unpin",0,0);s=run(s,"scrub",0,0);s=run(s,"release",0,0);assert(s.slots[0].phase==="retired","generation wrap");assert(step(s,"alloc",0,1)===null,"retired slot reuse");
 let t=run(init,"alloc",0,0);t=run(t,"prepare",0,0);t=run(t,"commit",0,0);t=run(t,"stop",0,0);assert(access(t,0,1,t.slots[0].gen),"sender STOP lost transferred value");let u=run(init,"alloc",0,0);u=run(u,"alloc",1,1);assert(step(u,"prepare",0,0)===null&&access(u,0,0,u.slots[0].gen),"receiver quota rollback");
 let mutation=clone(t);mutation.physical=0;let detected=false;try{invariant(mutation)}catch(e){detected=true}assert(detected,"negative control missed");
 return {states:seen.size,edges,rejections,counts,directed:"transfer-back ABA, pin/STOP, generation exhaustion, sender STOP, receiver quota rejection, accounting mutation"};
}
console.log(JSON.stringify(check(),null,2));
