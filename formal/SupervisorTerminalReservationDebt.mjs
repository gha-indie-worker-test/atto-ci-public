// Bounded executable reference, not an implementation or weak-memory proof.
// Admission reserves terminal-notice capacity; STOP retains physical pin debt;
// redemption requires exact parent ownership and completed physical settlement.
// Three child incarnations, two stable parents, two unique pins per incarnation,
// capacity two. Parent generation reuse, real scheduling and fairness excluded.
import assert from 'node:assert/strict';
function explore(mutant="correct"){
 const MAX=3,CAP=2;
 // Per generation: [owner (0 unused, 1/2 parent), phase, issued pins, outstanding pins].
 // Phase: 0 unused, 1 live, 2 stopping, 3 ready, 4 redeemed.
 // Two stable parent incarnations; a single reused child numeric ID.
 const init=[3,0,...Array(MAX).fill(0).flatMap(()=>[0,0,0,0])];
 const ix=g=>2+4*(g-1),rec=(s,g)=>s.slice(ix(g),ix(g)+4);
 const active=s=>{for(let g=1;g<=MAX;g++)if([1,2].includes(rec(s,g)[1]))return g;return 0;};
 const debt=(s,p=0)=>{let n=0;for(let g=1;g<=MAX;g++){const [o,ph]=rec(s,g);if(ph>=1&&ph<=3&&(!p||p===o))n++;}return n;};
 const live=(s,p)=>Boolean(s[0]&(1<<(p-1)));
 const events=[];
 for(let p=1;p<=2;p++){events.push(["admit",p,0],["parent_stop",p,0]);for(let g=1;g<=MAX;g++)events.push(["take",p,g]);}
 for(let g=1;g<=MAX;g++){events.push(["stop",g,0]);for(let k=0;k<2;k++)events.push(["pin",g,k],["settle",g,k]);}
 function step(s,[e,a,b]){
  let t=s.slice(),g=a,i=ix(g),[o,ph,issued,pins]=rec(s,g);
  switch(e){
   case "admit":
    if(!live(s,a)||active(s)||s[1]===MAX||(debt(s)>=CAP&&mutant!=="overbook"))return null;
    g=++t[1];i=ix(g);t.splice(i,4,a,1,0,0);break;
   case "parent_stop":
    if(!live(s,a)||(debt(s,a)&&mutant!=="parent_drops_debt"))return null;
    t[0]&=~(1<<(a-1));break;
   case "take":
    g=b;i=ix(g);[o,ph]=rec(s,g);
    if(!live(s,a)||(ph!==3&&!(mutant==="replay_take"&&ph===4))||(a!==o&&mutant!=="foreign_take"))return null;
    t[i+1]=4;break;
   case "pin":
    if(ph!==1||(issued&(1<<b)))return null;
    t[i+2]|=1<<b;t[i+3]|=1<<b;break;
   case "stop":
    if(ph!==1)return null;
    if(mutant==="stop_refunds"){t[i+3]=0;t[i+1]=3;}
    else t[i+1]=pins&&mutant!=="early_retire"?2:3;break;
   case "settle":
    if(mutant==="stale_settle"&&g!==active(s)&&active(s)){
      g=active(s);i=ix(g);[o,ph,issued,pins]=rec(s,g);
    }
    if(![1,2].includes(ph)||!(pins&(1<<b)))return null;
    t[i+3]&=~(1<<b);if(ph===2&&!t[i+3])t[i+1]=3;break;
   default:throw Error("unknown event");
  }
  return t;
 }
 function check(s,t,[e,a,b]){
  if(debt(t)>CAP)throw Error("reserved capacity exceeded");
  if(t[1]<s[1]||t[1]>MAX)throw Error("generation counter");
  let activeCount=0;
  for(let g=1;g<=MAX;g++){
   const [o,ph,issued,pins]=rec(t,g),[oldO,oldPh,oldIssued,oldPins]=rec(s,g);
   if(ph<oldPh||oldO&&oldO!==o||(issued&oldIssued)!==oldIssued)throw Error("identity or phase regressed");
   if((pins&issued)!==pins)throw Error("unissued pin");
   if(ph===0?(o||issued||pins||g<=t[1]):(g>t[1]||o<1||o>2))throw Error("generation admission mismatch");
   if(ph===1||ph===2)activeCount++;
   if(ph===2&&!pins)throw Error("unpublished completed stop");
   if(ph>=3&&pins)throw Error("retired while physical pins outstanding");
   if(ph>=1&&ph<=3&&!live(t,o))throw Error("parent retired with unread debt");
   if(oldPh!==ph&&ph===4&&(oldPh!==3||e!=="take"||a!==o||b!==g))throw Error("foreign or replayed notice");
   if(oldPins!==pins&&e==="settle"&&(a!==g||!(oldPins&(1<<b))||pins!==(oldPins&~(1<<b))))throw Error("stale or incorrect physical settlement");
   if(oldPins!==pins&&e!=="settle"&&e!=="pin")throw Error("pin debt lost");
   if(e==="stop"&&a===g&&oldPins!==pins)throw Error("STOP refunded pin");
  }
  if(activeCount>1)throw Error("two live incarnations");
  if(e==="take"&&debt(t)!==debt(s)-1)throw Error("nonlinear redemption");
 }
 const states=[init],paths=[[]],seen=new Set([init.join(",")]);let edges=0,denied=0,drains=0;
 for(let i=0;i<states.length;i++){
  const s=states[i];
  for(const ev of events){const t=step(s,ev);if(!t){denied++;continue;}edges++;try{check(s,t,ev);}catch(err){return {counterexample:[...paths[i],ev],reason:err.message};}const key=t.join(",");if(!seen.has(key)){seen.add(key);states.push(t);paths.push([...paths[i],ev]);}}
  if(mutant==="correct"){
   let d=s;const apply=ev=>{const t=step(d,ev);if(t){check(d,t,ev);d=t;}};
   for(let g=1;g<=MAX;g++){apply(["stop",g,0]);for(let k=0;k<2;k++)apply(["settle",g,k]);}
   for(let g=1;g<=MAX;g++)for(let p=1;p<=2;p++)apply(["take",p,g]);
   for(let p=1;p<=2;p++)apply(["parent_stop",p,0]);
   if(debt(d)||active(d)||d[0])throw Error("no constructive drain");drains++;
  }
 }
 return {states:states.length,edges,denied,drains};
}
const expected={"states":17116,"edges":40424,"denied":387476,"drains":17116};
assert.deepEqual(explore(),expected);
const mutants=["overbook","parent_drops_debt","foreign_take","early_retire","stale_settle","replay_take","stop_refunds"];
for(const name of mutants){
 const witness=explore(name);
 assert.ok(witness.counterexample, "surviving mutation: "+name);
 console.log(JSON.stringify({mutant:name,...witness}));
}
console.log("SUPERVISOR_TERMINAL_RESERVATION_PASS states=17116 edges=40424 denied=387476 drains=17116 mutants=7");
