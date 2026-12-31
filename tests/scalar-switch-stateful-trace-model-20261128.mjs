// HOST_ONLY finite abstract state, trap and evaluation-trace model. General effectful predicates are not yet implemented.
function checkEffectfulSwitch(){
 const domain=[-1,0,1,2];const labels=[[-1],[0],[1],[2],[-1,0],[1,2]];
 const atoms=[...labels.map(xs=>({labels:xs})),...[-1,0,1].map(delta=>({delta})),{trap:true}];
 let programs=0,checks=0,hoist=0,recompute=0,fallthrough=0;
 const evalGuard=(a,s)=>{if(a.trap){s.trace.push("trap");s.exit="trap";return false} s.trace.push("p"+a.delta);s.mem+=a.delta;return s.mem>=1;};
 const execute=(arms,initial,mode)=>{const s={mem:initial,subject:initial,trace:[],exit:"continue",selected:-1};const read=()=>{s.trace.push("subject");const v=s.mem;s.mem++;return v};let x=read();
 const body=i=>{s.trace.push("body"+i);s.mem+=i+1;s.selected=i;s.exit=i%2===0?"return":"continue";};
 if(mode==="optimized"||mode==="hoist"){let plan=[];for(let i=0;i<arms.length;){if(!arms[i].labels){plan.push({i,a:arms[i++]});continue}let table=new Map();while(i<arms.length&&arms[i].labels){for(const k of arms[i].labels)if(!table.has(k))table.set(k,i);i++}plan.push({table})}if(mode==="hoist"){plan=plan.filter(p=>p.table).concat(plan.filter(p=>!p.table));}for(const p of plan){if(p.table){if(p.table.has(x)){body(p.table.get(x));return s}}else{const b=evalGuard(p.a,s);if(s.exit==="trap")return s;if(b){body(p.i);return s}}}body(arms.length);return s}
 for(let i=0;i<arms.length;i++){const a=arms[i];let match;if(a.labels){if(mode==="recompute")x=read();match=a.labels.includes(x)}else{match=evalGuard(a,s);if(s.exit==="trap")return s}if(match){body(i);if(mode!=="fallthrough"||s.exit==="return")return s}}body(arms.length);return s};
 for(const a of atoms)for(const b of atoms)for(const c of atoms)for(const d of atoms){const arms=[a,b,c,d];programs++;for(const x of domain){const ref=JSON.stringify(execute(arms,x,"reference"));if(ref!==JSON.stringify(execute(arms,x,"optimized")))throw Error("effect trace differs");if(ref!==JSON.stringify(execute(arms,x,"hoist")))hoist++;if(ref!==JSON.stringify(execute(arms,x,"recompute")))recompute++;if(ref!==JSON.stringify(execute(arms,x,"fallthrough")))fallthrough++;checks++}}
 if(!hoist||!recompute||!fallthrough)throw Error("mutant survived");return {programs,checks,hoist,recompute,fallthrough};
}
console.log(JSON.stringify(checkEffectfulSwitch()));
