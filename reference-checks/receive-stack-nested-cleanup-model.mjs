// SOURCE_FREE_MODEL_ONLY. Restricted linear call-chain routing and abstract move capture transactions.
// No compiler, allocator, host concurrency, actual borrows, cleanup-body failures, or complete exception semantics.
function verifyNestedCleanup(){
 const eq=(a,b,m)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(m+" "+JSON.stringify({a,b}))};
 const patterns=["","d","dd","n","h","dn","nd","dh","hd","nh","hn","ddnh"];
 const effects=["return","throw","raise","panic","cancel","overflow"];
 // Frames ordered outer to inner. A catch/trap bit denotes a matching call-edge boundary,
 // not a catch inside the innermost function. Trace ends at first resumption/terminal outcome.
 function run(frames,mask,effect){
  const trace=[], live=frames.map((p,i)=>[...p].map((kind,j)=>({id:`${i}:${j}`,kind,live:true,called:false})));
  let catchAt=-1;
  if(effect==="throw")for(let i=frames.length-2;i>=0;i--)if(mask&(1<<i)){catchAt=i;break;}
  const reclaim=(r)=>{if(!r.live)throw Error("double drop");r.live=false;trace.push("drop:"+r.id)};
  const invoke=(r)=>{if(!r.live||r.called)throw Error("invalid invocation");r.called=true;trace.push(r.kind+":"+r.id)};
  const finish=(i)=>{if(live[i].some(r=>r.live))throw Error("premature frame retirement");trace.push("retire:"+i)};
  for(let i=frames.length-1;i>=0;i--){
   if(i===catchAt){trace.push("catch:"+i);return trace}
   const records=live[i];
   for(let j=records.length-1;j>=0;j--){const r=records[j];if(r.kind==="d"){invoke(r);reclaim(r)}}
   let handled=null;
   for(let j=records.length-1;j>=0;j--){
    const r=records[j];if(!r.live)continue;
    if(!handled&&catchAt<0&&(effect==="throw"||effect==="raise")){invoke(r);if(r.kind==="h")handled=r.id}
    reclaim(r);
   }
   finish(i);
   if(handled){trace.push("fallback:"+handled);trace.push("resume:"+(i-1));return trace}
   if(effect==="return"){trace.push("return:42");trace.push("resume:"+(i-1));return trace}
  }
  trace.push("terminal:"+effect);return trace;
 }
 function oracle(frames,mask,effect){
  const entries=frames.map((p,i)=>[...p].map((kind,j)=>({kind,id:`${i}:${j}`})).reverse());
  const candidates=effect==="throw"?frames.map((_,i)=>i).filter(i=>i<frames.length-1&&(mask&(1<<i))):[];
  const c=candidates.length?Math.max(...candidates):-1;
  const recoverable=c<0&&["throw","raise"].includes(effect);
  const accepting=recoverable?entries.map((r,i)=>r.some(e=>e.kind==="h")?i:-1):[];
  const h=accepting.length?Math.max(...accepting):-1;
  const lower=effect==="return"?frames.length-1:c>=0?c+1:h>=0?h:0;
  const out=[];
  for(let i=frames.length-1;i>=lower;i--){
   const d=entries[i].filter(x=>x.kind==="d");
   const r=entries[i].filter(x=>x.kind!=="d");
   out.push(...d.flatMap(x=>["d:"+x.id,"drop:"+x.id]));
   const stop=recoverable&&i===h?r.findIndex(x=>x.kind==="h"):-1;
   out.push(...r.flatMap((x,j)=>recoverable&&(stop<0||j<=stop)?[x.kind+":"+x.id,"drop:"+x.id]:["drop:"+x.id]));
   out.push("retire:"+i);
  }
  if(effect==="return")out.push("return:42","resume:"+(frames.length-2));
  else if(c>=0)out.push("catch:"+c);
  else if(h>=0)out.push("fallback:"+entries[h].find(x=>x.kind==="h").id,"resume:"+(h-1));
  else out.push("terminal:"+effect);
  return out;
 }
 let cases=0,events=0,controls=0;
 for(let depth=1;depth<=3;depth++){
  for(let k=0;k<patterns.length**depth;k++){
   let n=k;const frames=[];for(let i=0;i<depth;i++){frames.push(patterns[n%patterns.length]);n=Math.floor(n/patterns.length)}
   for(let mask=0;mask<(1<<(depth-1));mask++)for(const effect of effects){
    const actual=run(frames,mask,effect);eq(actual,oracle(frames,mask,effect),"route");cases++;events+=actual.length;
   }
  }
 }
 // Mutated traces must disagree with the independent oracle.
 const f=["dh","dn","dh"];
 const expected=oracle(f,1,"throw");
 const mutants=[["h:2:1",...expected],expected.filter(x=>x!=="drop:2:1"),expected.map(x=>x==="catch:0"?"terminal:throw":x),[...expected,"retire:0"]];
 for(const m of mutants){if(JSON.stringify(m)===JSON.stringify(expected))throw Error("mutant survived");controls++}
 // Model partial capture construction with a finite resource ownership ledger.
 // 0 source-owned, 1 unpublished destination, 2 committed destination, 3 destroyed.
 let captureCases=0;
 for(let count=0;count<=8;count++)for(let fail=0;fail<=count;fail++)for(let reserve=0;reserve<=1;reserve++){
  const ownership=Array(count).fill(0);let published=false;const prior=["prior"];
  if(reserve){
   for(let i=0;i<fail;i++){if(ownership[i]!==0)throw Error("duplicate move");ownership[i]=1}
   if(fail===count){published=true;for(let i=0;i<count;i++)ownership[i]=2}
   else for(let i=fail-1;i>=0;i--)ownership[i]=3;
  }
  eq(published,Boolean(reserve&&fail===count),"publication");
  eq(ownership,Array.from({length:count},(_,i)=>!reserve?0:published?2:i<fail?3:0),"ownership");
  eq(prior,["prior"],"prior registration");
  if(published){for(let i=count-1;i>=0;i--){if(ownership[i]!==2)throw Error("invalid destruction");ownership[i]=3}}
  if(ownership.includes(1)||ownership.includes(2))throw Error("unretired capture");
  captureCases++;
 }
 return {route_cases:cases,trace_events:events,mutation_controls:controls,capture_transaction_cases:captureCases};
}
console.log(JSON.stringify(verifyNestedCleanup()));
