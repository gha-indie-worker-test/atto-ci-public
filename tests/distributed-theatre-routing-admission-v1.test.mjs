import { test } from 'node:test';

// Finite HOST_ONLY reference model; not a transport/runtime implementation.
function checkModel(mutant='none'){
  let checks=0;const assert=(x,msg)=>{checks++;if(!x)throw Error(msg)};
  function eligible(e){return (mutant==='ignore_auth'||e.authorized)&&e.current&&e.compatible&&e.ready&&e.capacity}
  function forward(r,next){if(r.hops<=0||(mutant!=='allow_cycle'&&r.visited.includes(next)))return null;return {hops:r.hops-1,visited:[...r.visited,next]}}
  function transition(s,event){
    let n={...s};
    if(event==="grant"){if(!s.granted||mutant==='duplicate_credit'){n.granted=true;n.credit++}}
    if(event==="admit"){if(s.credit>0&&s.inflight<2){n.credit--;n.inflight++}}
    if(event==="retire"){if(s.inflight>0){n.inflight--;n.retired++}}
    return n
  }
  function classify(sent,commitKnown,timeout){return commitKnown?"committed":!sent?"not_admitted":timeout?(mutant==="timeout_as_reject"?"not_admitted":"unknown"):"pending"}
  for(let m=0;m<32;m++){let e=Object.fromEntries(["authorized","current","compatible","ready","capacity"].map((k,i)=>[k,Boolean(m&(1<<i))]));assert(eligible(e)===(m===31),"eligibility");}
  let paths=0;function visit(r){paths++;for(let next=0;next<4;next++){let n=forward(r,next);if(n){assert(n.hops===r.hops-1,"budget");assert(new Set(n.visited).size===n.visited.length,"cycle");visit(n)}else assert(r.hops===0||r.visited.includes(next),"unexpected reject")}}
  for(let hops=0;hops<=4;hops++)visit({hops,visited:[0]});
  let seen=new Set(), frontier=[{credit:1,inflight:0,retired:0,granted:false}];for(let d=0;d<=8;d++){let next=[];for(let s of frontier){let key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);assert(s.credit>=0&&s.inflight>=0&&s.inflight<=2,"capacity");assert(s.credit+s.inflight+s.retired===1+Number(s.granted),"conservation");for(let ev of ["grant","admit","retire"]){let n=transition(s,ev);if(ev==="grant"&&s.granted)assert(n.credit===s.credit,"duplicate grant");next.push(n)}}frontier=next}
  for(let sent of [false,true])for(let known of [false,true])for(let timeout of [false,true]){if(known&&!sent)continue;let c=classify(sent,known,timeout);assert(!sent?c==="not_admitted":known?c==="committed":timeout?c==="unknown":c==="pending","outcome")}
  return {checks,paths,creditStates:seen.size}
}

test('distributed theatre admission finite exploration and negative controls', () => {
  const result=checkModel();
  const controls={ignore_auth:'eligibility',allow_cycle:'cycle',duplicate_credit:'duplicate grant',timeout_as_reject:'outcome'};
  for(const [mutant,expected] of Object.entries(controls)){
    let detected=false;
    try { checkModel(mutant); } catch(e) { if(e.message!==expected) throw e; detected=true; }
    if(!detected) throw Error('surviving mutant: '+mutant);
  }
  console.log(JSON.stringify({...result,detectedMutants:Object.keys(controls)}));
});
