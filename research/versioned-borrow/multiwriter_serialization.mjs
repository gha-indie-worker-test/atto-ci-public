// Finite SC model: two writers, each stages a candidate from the value it validates.
// Baseline enforces one writer at a time; mutants remove exclusion and expose a lost update.
function multiwriter(){const init={owner:[],gen:0,value:0,phase:[0,0],base:[null,null],candidate:[null,null]};const key=JSON.stringify;
function* next(s,fault){for(let i=0;i<2;i++){
if(s.phase[i]===0&&(s.owner.length===0||fault!=="locked"))yield [`W${i} acquire`,{...s,owner:[...s.owner,i],phase:s.phase.map((v,j)=>j===i?1:v)}];
if(s.phase[i]===1)yield [`W${i} stage at g${s.gen}`,{...s,base:s.base.map((v,j)=>j===i?s.gen:v),candidate:s.candidate.map((v,j)=>j===i?s.value+1:v),phase:s.phase.map((v,j)=>j===i?2:v)}];
if(s.phase[i]===2)yield [`W${i} publish candidate ${s.candidate[i]}`,{...s,gen:s.gen+1,value:s.candidate[i],phase:s.phase.map((v,j)=>j===i?3:v)}];
if(s.phase[i]===3)yield [`W${i} release`,{...s,owner:s.owner.filter(x=>x!==i),phase:s.phase.map((v,j)=>j===i?4:v)}];
}}
function explore(fault){const q=[init],parent=[null],seen=new Set([key(init)]);let edges=0;for(let n=0;n<q.length;n++){const s=q[n];const violation=fault==="lost_update"?(s.value!==s.gen?"lost update: two writers committed from the same staged value":null):(s.owner.length>1?"mutual exclusion violated":null);if(violation){let trace=[],j=n;while(parent[j]){const [p,l]=parent[j];trace.push(l);j=p;}return {states:q.length,edges,violation,trace:trace.reverse()};}for(const [l,t] of next(s,fault)){edges++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);parent.push([n,l]);}}}return {states:q.length,edges,violation:null};}
const results=[{fault:"serialized",...explore("locked")},{fault:"lock removed",...explore("unlocked")},{fault:"stale staged candidate",...explore("lost_update")}];if(results[0].violation||!results[1].violation||!results[2].violation)throw Error(JSON.stringify(results));return results;}
for(const r of multiwriter())console.log(JSON.stringify(r));
