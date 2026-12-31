// Bounded two-slot, three-generation reference; not production runtime or concurrent proof.
function verify(){
 const F=0,P=1,R=2,T=3,C=4,M=3,S=2;
 const initial={g:1,closed:false,slots:[[0,F],[0,F]]};
 const copy=s=>({g:s.g,closed:s.closed,slots:s.slots.map(x=>x.slice())});
 const key=s=>JSON.stringify(s);
 const actions=[{op:"close"},{op:"advance"}];
 for(let i=0;i<2;i++){actions.push({op:"issue",i});for(let g=1;g<=M;g++)for(let id=1;id<=S;id++)for(const op of ["claim","cancel","release"])actions.push({op,i,g,id})}
 const ready=s=>s.closed&&s.slots.every(x=>x[1]!==R);
 function step(s,a,m=""){const n=copy(s);let ok=false;
 if(a.op==="close"&&!s.closed){n.closed=true;n.slots=n.slots.map(([id,p])=>[id,p===P?C:m==="dropRunning"&&p===R?T:p]);ok=true}
 else if(a.op==="advance"&&!s.closed&&(s.g<M||m==="wrap")&&(s.slots.every(x=>x[1]!==R)||m==="advanceRunning")){n.g=s.g===M?1:s.g+1;n.slots=[[0,F],[0,F]];ok=true}
 else if(a.op==="issue"&&!s.closed){const [id,p]=s.slots[a.i];if((p===F||p===T||p===C)&&(id<S||m==="reuseSerial")){n.slots[a.i]=[id===S?1:id+1,P];ok=true}}
 else if(["claim","cancel","release"].includes(a.op)){const [id,p]=s.slots[a.i];if((a.g===s.g||m==="ignoreGeneration")&&(a.id===id||m==="ignoreSerial")){if(a.op==="claim"&&p===P&&!s.closed){n.slots[a.i][1]=R;ok=true}else if(a.op==="cancel"&&p===P){n.slots[a.i][1]=C;ok=true}else if(a.op==="release"&&p===R){n.slots[a.i][1]=T;ok=true}}}
 return {n,ok}}
 function allowed(s,a){if(a.op==="close")return !s.closed;if(a.op==="advance")return !s.closed&&s.g<M&&!s.slots.some(x=>x[1]===R);const [id,p]=s.slots[a.i];if(a.op==="issue")return !s.closed&&id<S&&[F,T,C].includes(p);if(a.g!==s.g||a.id!==id)return false;return a.op==="claim"?p===P&&!s.closed:a.op==="cancel"?p===P:p===R}
 function valid(s,a,{n,ok}){if(ok!==allowed(s,a))return false;if(!ok)return key(n)===key(s);if(n.g<s.g||n.g>M||s.closed&&!n.closed||ready(s)&&!ready(n))return false;if(n.closed&&n.slots.some(x=>x[1]===P))return false;if(a.op==="advance")return n.g===s.g+1&&s.slots.every(x=>x[1]!==R)&&n.slots.every(x=>x[0]===0&&x[1]===F);
 if(n.g!==s.g)return false;
 for(let i=0;i<2;i++){const [id,p]=s.slots[i],[nid,np]=n.slots[i];if(a.op==="close"){if(nid!==id||np!==(p===P?C:p))return false;continue}if(i!==a.i){if(id!==nid||p!==np)return false;continue}if(a.op==="issue"){if(nid!==id+1||np!==P)return false}else if(nid!==id||np!==({claim:R,cancel:C,release:T}[a.op]))return false}return true}
 const states=[initial],seen=new Set([key(initial)]);const counts={states:0,edges:0,accepted:0,rejected:0,staleRejected:0,generationExhausted:0,serialExhausted:0,retainedClose:0,readyAbsorbing:0};const mutants=Object.fromEntries(["wrap","advanceRunning","dropRunning","reuseSerial","ignoreGeneration","ignoreSerial"].map(m=>[m,0]));
 for(let i=0;i<states.length;i++){const s=states[i];for(const a of actions){const r=step(s,a);if(!valid(s,a,r))throw Error("invariant "+key(s)+JSON.stringify(a));counts.edges++;counts[r.ok?"accepted":"rejected"]++;if(["claim","cancel","release"].includes(a.op)&&(a.g!==s.g||a.id!==s.slots[a.i][0])){if(r.ok)throw Error("stale accepted");counts.staleRejected++}if(a.op==="advance"&&s.g===M&&!s.closed&&!s.slots.some(x=>x[1]===R))counts.generationExhausted++;if(a.op==="issue"&&!s.closed&&s.slots[a.i][0]===S&&[T,C].includes(s.slots[a.i][1]))counts.serialExhausted++;if(a.op==="close"&&r.ok&&s.slots.some(x=>x[1]===R))counts.retainedClose++;if(ready(s))counts.readyAbsorbing++;for(const m of Object.keys(mutants))if(!valid(s,a,step(s,a,m)))mutants[m]++;const k=key(r.n);if(!seen.has(k)){seen.add(k);states.push(r.n)}}}counts.states=states.length;if(Object.values(mutants).some(n=>!n))throw Error("missing mutant");return {counts,mutants}}
console.log(JSON.stringify(verify()));
