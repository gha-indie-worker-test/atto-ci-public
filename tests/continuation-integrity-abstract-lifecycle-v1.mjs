// Source-free model verification; no runtime refinement or guest certification.
// Run: node tests/continuation-integrity-abstract-lifecycle-v1.mjs
import { readFileSync } from 'node:fs';
function verify(model){
  const assert=(cond,msg)=>{if(!cond)throw Error(msg)};
  const states=["waiting","admitted","completed","cancelled","retired"];
  const events=["admit","cancel","finish","retire"];
  assert(model.initial==="waiting"&&model.defaultTransition==="no_change"&&model.certification===false,"bad model scope");
  assert(JSON.stringify(model.states)===JSON.stringify(states)&&JSON.stringify(model.events)===JSON.stringify(events),"unexpected state/event domain");
  const expected=new Map([
    ["waiting/admit","admitted"],["waiting/cancel","cancelled"],
    ["admitted/finish","completed"],["completed/retire","retired"],
    ["cancelled/retire","retired"]
  ]);
  function explore(transitions){
    const relation=new Map();
    for(const t of transitions){
      assert(states.includes(t.from)&&states.includes(t.to)&&events.includes(t.event),"unknown transition");
      const key=t.from+"/"+t.event;
      assert(!relation.has(key),"duplicate transition");
      relation.set(key,t.to);
    }
    const seen=new Set(), queue=[{phase:"waiting",admitted:0,cancelled:0,finished:0}], terminals=new Set();
    let checked=0;
    for(let i=0;i<queue.length;i++){
      const s=queue[i], key=JSON.stringify(s);
      if(seen.has(key))continue;
      seen.add(key);
      if(s.phase==="retired")terminals.add(s.cancelled?"cancelled":"completed");
      for(const event of events){
        checked++;
        const pair=s.phase+"/"+event, next=relation.get(pair);
        assert(next===expected.get(pair),"unexpected transition: "+pair);
        if(next===undefined)continue;
        const t={phase:next,admitted:s.admitted+Number(event==="admit"),cancelled:s.cancelled+Number(event==="cancel"),finished:s.finished+Number(event==="finish")};
        assert(t.admitted<=1&&t.cancelled<=1&&t.finished<=1,"nonlinear history");
        assert(!(t.admitted&&t.cancelled)&&t.finished<=t.admitted,"inconsistent outcomes");
        if(t.phase==="retired")assert(t.finished+t.cancelled===1,"nonterminal retirement");
        queue.push(t);
      }
    }
    assert(terminals.size===2,"missing terminal path");
    return {reachableHistoryStates:seen.size,eventChecks:checked,terminals:[...terminals].sort()};
  }
  const baseline=explore(model.transitions);
  const mutations=[
    ["duplicateAdmission",{from:"admitted",event:"admit",to:"admitted"}],
    ["cancelledAdmission",{from:"cancelled",event:"admit",to:"admitted"}],
    ["finishBeforeAdmission",{from:"waiting",event:"finish",to:"completed"}],
    ["prematureRetirement",{from:"admitted",event:"retire",to:"retired"}],
    ["missingCompletion",null],
    ["ambiguousTransition",{from:"waiting",event:"admit",to:"cancelled"}]
  ];
  const rejected=[];
  for(const [name,extra] of mutations){
    const altered=extra?[...model.transitions,extra]:model.transitions.filter(t=>t.event!=="finish");
    let failed=false;
    try{explore(altered)}catch{failed=true}
    assert(failed,"mutation accepted: "+name);rejected.push(name);
  }
  return {baseline,rejectedMutations:rejected,certification:false};
}
const model=JSON.parse(readFileSync(new URL('../formal/continuation-integrity-abstract-lifecycle-v1.json', import.meta.url), 'utf8'));
console.log(JSON.stringify(verify(model), null, 2));
