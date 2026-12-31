// Bounded abstract interleavings, not a production concurrency or crypto proof.
// Two request tickets, one actor, one capability, one revocation, one generation and epoch advance.
// Commit is the atomic linearization point; speculative check is advisory only.
// Ticket context and identity are abstract verified facts. No crashes, weak memory or regrant.
function check() {
  const events=["check0","commit0","check1","commit1","revoke","rotate","migrate"];
  const schedules=[];
  function perm(prefix,rest){if(!rest.length){schedules.push(prefix);return;}for(const ev of rest){if(ev.startsWith("commit")&&!prefix.includes("check"+ev.at(-1)))continue;perm([...prefix,ev],rest.filter(e=>e!==ev));}}
  perm([],events);
  const mutants=["cached-check","no-replay","no-revoke","no-epoch","no-generation"];
  const killed=Object.fromEntries(mutants.map(m=>[m,0]));
  let histories=0,commits=0,accepted=0,rejected=0;
  for(const schedule of schedules)for(const same of [false,true])for(const g1 of [0,1])for(const e1 of [0,1]){
    const tickets=[{g:0,e:0,n:0},{g:g1,e:e1,n:same?0:1}];
    const id=t=>`${t.g}:${t.e}:${t.n}`;
    function simulate(mutant){
      let g=0,e=0,revoked=false;const used=new Set(),checks=[false,false],actual=[];
      function allowed(t){return (mutant==="no-generation"||t.g===g)&&(mutant==="no-epoch"||t.e===e)&&(mutant==="no-revoke"||!revoked)&&(mutant==="no-replay"||!used.has(id(t)));}
      for(const ev of schedule){if(ev==="revoke"){revoked=true;continue;}if(ev==="rotate"){e++;continue;}if(ev==="migrate"){g++;continue;}const i=Number(ev.at(-1)),t=tickets[i];if(ev.startsWith("check")){checks[i]=allowed(t);continue;}const ok=mutant==="cached-check"?checks[i]:allowed(t);if(ok)used.add(id(t));actual.push(ok);}
      return actual;
    }
    // Independent oracle reconstructs context at each commit directly from preceding events.
    const ledger=new Set(),expected=[];
    for(let pos=0;pos<schedule.length;pos++){const ev=schedule[pos];if(!ev.startsWith("commit"))continue;const t=tickets[Number(ev.at(-1))],prefix=schedule.slice(0,pos);const valid=t.g===Number(prefix.includes("migrate"))&&t.e===Number(prefix.includes("rotate"))&&!prefix.includes("revoke")&&!ledger.has(id(t));if(valid)ledger.add(id(t));expected.push(valid);}
    const actual=simulate(null);if(actual.join()!==expected.join())throw Error("reference mismatch");
    histories++;for(const ok of actual){commits++;if(ok)accepted++;else rejected++;}
    for(const m of mutants)if(simulate(m).join()!==expected.join())killed[m]++;
  }
  if(schedules.length!==1260||histories!==10080||commits!==20160||accepted+rejected!==commits||Object.values(killed).some(v=>v===0))throw Error("coverage failure");
  return {schedules:schedules.length,histories,commits,accepted,rejected,mutants:killed};
}
console.log(JSON.stringify(check()));
