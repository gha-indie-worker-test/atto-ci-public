// Abstract STOP receipt model: four independent success/failure receipts, timeout is observer-only.
// Not a Java memory-model or production scheduler proof.
function verify(){
 const init={stop:false,gate:[0,0,0,0],terminal:false,quarantine:false,timeout:false};
 const actions=[["stop"],["timeout"],...Array.from({length:4},(_,i)=>[["settle",i],["fail",i]]).flat()];
 const key=JSON.stringify,clone=s=>JSON.parse(key(s));
 function step(s,a,mutant=""){
  const [op,i]=a,t=clone(s);
  if(s.terminal)return null;
  if(op==="stop"){if(s.stop)return null;t.stop=true;}
  else if(op==="timeout"){if(!s.stop||s.timeout)return null;t.timeout=true;if(mutant==="timeoutReclaims")t.terminal=true;}
  else {if(s.gate[i]!==0)return null;t.gate[i]=op==="fail"?2:1;if(op==="fail"&&mutant!=="failureAsSuccess")t.quarantine=true;}
  const complete=t.stop&&!t.quarantine&&t.gate.every(x=>x===1);
  const incorrectlyComplete=mutant==="ignoreCallback"&&t.stop&&!t.quarantine&&t.gate.slice(0,3).every(x=>x===1);
  const ignoreFail=mutant==="failureAsSuccess"&&t.stop&&t.gate.every(x=>x!==0);
  if((complete||incorrectlyComplete||ignoreFail)&&!(mutant==="lostLastRetry"&&op==="settle"))t.terminal=true;
  return t;
 }
 function violation(t){if(t.terminal&&(!t.stop||t.quarantine||t.gate.some(x=>x!==1)))return "premature retirement";if(t.stop&&!t.quarantine&&t.gate.every(x=>x===1)&&!t.terminal)return "lost finalization retry";if(t.gate.includes(2)&&!t.quarantine)return "failed receipt treated as success";return null}
 const q=[init],seen=new Set([key(init)]),faults={};let edges=0,denied=0,timeoutNonterminal=0,terminal=0,quarantined=0;
 const mutants=["timeoutReclaims","ignoreCallback","failureAsSuccess","lostLastRetry"];
 for(let k=0;k<q.length;k++){const s=q[k];if(s.timeout&&!s.terminal)timeoutNonterminal++;if(s.terminal)terminal++;if(s.quarantine)quarantined++;
 for(const a of actions){const t=step(s,a);if(t){edges++;const v=violation(t);if(v)throw Error(v);const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t)}}else denied++;
 for(const m of mutants){if(faults[m])continue;const x=step(s,a,m);if(x&&violation(x))faults[m]={reason:violation(x),action:a};}
 }}
 if(Object.keys(faults).length!==mutants.length||!terminal||!timeoutNonterminal||!quarantined)throw Error("coverage");
 return {states:q.length,edges,denied,terminal,quarantined,timeoutNonterminal,faults};
}
const r=verify();if(JSON.stringify(r)!=="{\"states\":243,\"edges\":809,\"denied\":1621,\"terminal\":2,\"quarantined\":195,\"timeoutNonterminal\":80,\"faults\":{\"failureAsSuccess\":{\"reason\":\"failed receipt treated as success\",\"action\":[\"fail\",0]},\"timeoutReclaims\":{\"reason\":\"premature retirement\",\"action\":[\"timeout\"]},\"ignoreCallback\":{\"reason\":\"premature retirement\",\"action\":[\"settle\",2]},\"lostLastRetry\":{\"reason\":\"lost finalization retry\",\"action\":[\"settle\",3]}}}")throw Error('coverage changed');console.log('STOP_RECEIPT_TIMEOUT_PASS '+JSON.stringify(r));
