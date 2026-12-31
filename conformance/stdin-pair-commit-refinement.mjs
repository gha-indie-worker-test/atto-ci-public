// Finite transition refinement for the owner-lane pair-commit primitive.
// Enumerate both gate states (including ordinary next, abandoned carrier,
// staged EOF/failure and retired/not-retired), exact/stale/foreign/null
// arguments and aliased endpoints. Compare a guard/dispatch/abandon
// implementation-shaped transition to a declarative atomic specification.
// This is a bounded abstraction, not machine-code or concurrency refinement.
const copy=s=>JSON.parse(JSON.stringify(s)),key=JSON.stringify;
const outcomes=[0,1,2,3,4]; // no outcome, record, EOF, failure, malformed
function states(id){
 const out=[];
 for(const outcome of outcomes){
  out.push({id,op:0,held:false,retired:false,abandoned:false,outcome,lease:true,consumed:0});
  for(const held of [false,true])for(const retired of [false,true])
   out.push({id,op:id,held,retired,abandoned:false,outcome,lease:true,consumed:0});
  for(const held of [false,true])
   out.push({id,op:id,held,retired:false,abandoned:true,outcome,lease:true,consumed:0});
 }
 out.push({id,op:0,held:false,retired:false,abandoned:false,outcome:0,lease:false,consumed:0});
 return out;
}
const active=(g,t)=>g.op!==0&&g.op===t&&g.held&&!g.abandoned&&g.lease;
function clear(g){g.op=0;g.held=false;g.retired=false;g.abandoned=false;}
function reference(s,w,l,alias){
 const t=copy(s),a=s[0],b=alias?s[0]:s[1];
 if(alias||!active(a,w)||!active(b,l))return {state:"stale",t,exposed:0};
 if(!a.retired||!a.outcome)return {state:"waiting",t,exposed:0};
 const outcome=a.outcome;
 t[0]={...t[0],op:0,held:false,retired:false,abandoned:false,outcome:0,consumed:outcome,lease:outcome===1};
 t[1]=b.retired?{...t[1],op:0,held:false,retired:false,abandoned:false}:{...t[1],abandoned:true};
 return {state:"ready",t,exposed:outcome};
}
function implementation(s,w,l,alias,mutant){
 const t=copy(s),a=t[0],b=alias?a:t[1];
 const live=(g,x)=>g.op!==0&&(g.op===x||mutant==="ignore-token")&&(g.held||mutant==="ordinary-next")&&!g.abandoned&&g.lease;
 if((alias&&mutant!=="allow-alias")||!live(a,w)||(!live(b,l)&&mutant!=="ignore-loser"))
  return {state:"stale",t,exposed:0};
 if((!a.retired&&mutant!=="early-winner")||!a.outcome)return {state:"waiting",t,exposed:0};
 // Allocation failure before consumption is separately represented by the
 // reference unchanged state; only successful dispatch enters this transition.
 const outcome=a.outcome;a.consumed=outcome;a.outcome=0;a.lease=outcome===1;clear(a);
 if(mutant==="expose-early")return {state:"ready",t,exposed:outcome};
 if(b.retired||mutant==="early-loser-release")clear(b);
 else b.abandoned=true;
 if(mutant==="drop-loser-outcome")b.outcome=0;
 return {state:"ready",t,exposed:outcome};
}
function verify(mutant=""){
 let cases=0,ready=0,waiting=0,stale=0,terminal=0,loserPending=0,loserStaged=0,aliasCases=0;
 for(const a of states(1))for(const b of states(2))
 for(const w of [0,1,2,3])for(const l of [0,1,2,3])for(const alias of [false,true]){
  const s=[a,b],expected=reference(s,w,l,alias),got=implementation(s,w,l,alias,mutant);cases++;
  if(key(expected)!==key(got))return {mutant,cases,w,l,alias,s,expected,got};
  if(alias)aliasCases++;
  if(got.state==="ready"){ready++;if(got.exposed>1)terminal++;if(!b.retired)loserPending++;if(b.outcome)loserStaged++;
    if(got.t[1].outcome!==b.outcome||got.t[1].lease!==b.lease)throw Error("loser conservation");
  }else if(got.state==="waiting")waiting++;else stale++;
 }
 return {cases,ready,waiting,stale,terminal,loserPending,loserStaged,aliasCases};
}
const result=verify();
if(!result.ready||!result.waiting||!result.stale||!result.terminal||!result.loserPending||!result.loserStaged||!result.aliasCases)throw Error(JSON.stringify(result));
const controls=["ignore-token","ordinary-next","allow-alias","ignore-loser","early-winner","expose-early","early-loser-release","drop-loser-outcome"].map(verify);
for(const c of controls)if(!c.expected)throw Error("undetected "+c.mutant);
console.log(JSON.stringify({result,controls:controls.map(c=>({mutant:c.mutant,cases:c.cases,w:c.w,l:c.l,alias:c.alias,expected:c.expected.state,actual:c.got.state}))},null,2));
