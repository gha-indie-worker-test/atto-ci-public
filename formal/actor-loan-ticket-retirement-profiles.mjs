// Candidate distinction: sealed-state authority vs physical arena cleanup.
// Bounded serialized transition model, NOT runtime/guest refinement.
// One admitted turn, two independently issued lifetime pins, one read loan.
// A failed physical reclaim may retry; charges are refunded only after scrub.
const profiles=["sealed-state","admitted-arena-turn"];
const actions=["enter","exit","allocate","read","write","drop","loan","release-loan","pin0","pin1","release0","release1","stop","quiesce","scrub-fail","scrub-ok","refund"];
const initial={sealed:false,turn:false,entered:false,slot:false,value:0,loan:false,pins:0,issued:0,quiescent:false,scrubbed:false,charged:true,refunds:0};
const key=s=>JSON.stringify(s);
function step(s,a,profile,mut="none"){
 const n={...s};
 const open=!s.sealed||(mut==="post-seal-admission"&&!s.scrubbed);
 const access=s.turn&&s.slot&&(open||profile==="admitted-arena-turn"||mut==="sealed-access");
 const bit=a.endsWith("0")?1:2;
 switch(a){
 case "enter":if(!open||s.entered)return null;n.turn=n.entered=true;break;
 case "exit":if(!s.turn)return null;n.turn=false;break;
 case "allocate":if(!open||!s.turn||s.slot)return null;n.slot=true;n.value=0;break;
 case "read":if(!access)return null;break;
 case "write":if(!access||s.loan&&mut!=="write-with-loan")return null;n.value=1-s.value;break;
 case "drop":if(!access||s.loan)return null;n.slot=false;n.value=0;break;
 case "loan":if(!open||!s.turn||!s.slot||s.loan)return null;n.loan=true;break;
 case "release-loan":if(!s.loan)return null;n.loan=false;break;
 case "pin0":case "pin1":
  if(!open||!s.turn||(s.issued&bit))return null;n.pins|=bit;n.issued|=bit;break;
 case "release0":case "release1":
  if(!(s.pins&bit)){if(mut!=="duplicate-consumes-peer"||!s.pins)return null;n.pins=0;break;}
  n.pins&=~bit;break;
 case "stop":if(s.sealed)return null;n.sealed=true;break;
 case "quiesce":if(!s.sealed||s.quiescent||s.turn&&mut!=="early-quiesce")return null;n.quiescent=true;break;
 case "scrub-fail":case "scrub-ok":
  if(!s.sealed||!s.quiescent||s.turn||s.loan||(s.pins&&mut!=="ignore-pins")||s.scrubbed)return null;
  if(a==="scrub-ok"){n.scrubbed=true;n.slot=false;n.value=0;}
  else if(mut==="refund-on-failure"){n.charged=false;n.refunds++;}
  break;
 case "refund":if((!s.scrubbed&&mut!=="refund-before-scrub")||!s.charged)return null;n.charged=false;n.refunds++;break;
 default:throw Error(a);
 }
 return n;
}
function violation(s,a,n,profile){
 if(s.sealed&&!n.sealed)return "seal reversed";
 if(s.sealed&&["enter","allocate","loan","pin0","pin1"].includes(a))return "admission reopened";
 if(s.sealed&&profile==="sealed-state"&&["read","write","drop"].includes(a))return "sealed guest access";
 if(a==="write"&&s.loan)return "write overlaps read loan";
 if(a.startsWith("release")&&a!=="release-loan"){
  const bit=a==="release0"?1:2;
  if(!(s.pins&bit)||n.pins!==(s.pins&~bit))return "duplicate or foreign release consumed owner";
 }
 if(n.quiescent&&n.turn)return "quiescence while turn active";
 if(n.scrubbed&&(!n.sealed||!n.quiescent||n.turn||n.loan||n.pins||n.slot||n.value!==0))return "scrub before physical quiescence";
 if(!n.charged&&!n.scrubbed)return "capacity refunded before scrub";
 if(n.refunds>1||n.refunds!==(n.charged?0:1))return "invalid refund accounting";
 if(a==="scrub-fail"&&key(s)!==key(n))return "failed scrub published progress";
 return null;
}
function explore(profile,mut){
 const q=[initial],seen=new Set([key(initial)]),traces=[[]];
 let attempted=0,admitted=0;
 for(let i=0;i<q.length;i++)for(const a of actions){
  attempted++;const s=q[i],n=step(s,a,profile,mut);if(!n)continue;admitted++;
  const bad=violation(s,a,n,profile),trace=[...traces[i],a];
  if(bad)return {states:seen.size,attempted,admitted,violation:bad,witness:trace};
  const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);traces.push(trace);}
 }
 return {states:seen.size,attempted,admitted,violation:null};
}
// Explicitly distinguish a cleanup turn from sealed-state guest authority.
// Both profiles retain the same no-new-admission and physical-refund rules.
const controls=[
 ["enter",true,true],["allocate",true,true],["write",true,true],
 ["pin0",true,true],["pin1",true,true],["loan",true,true],["stop",true,true],
 ["read",false,true],["write",false,false],["release-loan",true,true],
 ["write",false,true],["allocate",false,false],["loan",false,false],
 ["drop",false,true],["quiesce",false,false],["exit",true,true],
 ["quiesce",true,true],["scrub-ok",false,false],["release0",true,true],
 ["release0",false,false],["scrub-ok",false,false],["release1",true,true],
 ["scrub-fail",true,true],["refund",false,false],["scrub-ok",true,true],
 ["refund",true,true],["refund",false,false]
];
const references={},mutants={};let directed=0;
for(const [i,profile] of profiles.entries()){
 let s=initial;
 for(const [a,...expected] of controls){
  const n=step(s,a,profile);if(Boolean(n)!==expected[i])throw Error(profile+" "+a);
  if(n){const bad=violation(s,a,n,profile);if(bad)throw Error(bad);s=n;}
  directed++;
 }
 if(s.charged||s.refunds!==1||!s.scrubbed)throw Error("positive retirement did not complete");
 const r=explore(profile,"none");if(r.violation)throw Error(JSON.stringify(r));references[profile]=r;
}
for(const mut of ["post-seal-admission","sealed-access","write-with-loan","duplicate-consumes-peer","early-quiesce","ignore-pins","refund-on-failure","refund-before-scrub"]){
 const r=explore("sealed-state",mut);if(!r.violation)throw Error("undetected "+mut);mutants[mut]=r;
}
console.log(JSON.stringify({scope:"ABSTRACT_HOST_ONLY",references,directed,mutants},null,2));
