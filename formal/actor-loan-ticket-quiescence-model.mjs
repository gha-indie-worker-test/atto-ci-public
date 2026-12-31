// Independent bounded candidate model; not implementation refinement or guest CI.
// Two participants, three incarnations, three distinct tickets per incarnation.
// STOP request closes admission; release remains possible until quiescent.
// Candidate conservative rule: no guest reads/writes after STOP request.
// No liveness, fairness, actual memory reclamation, or backend evidence claim.
const generations=3, tickets=3, owners=2;
const initial={gen:0,issued:0,phase:"live",held:[null,null],writes:0};
const key=s=>JSON.stringify(s);
const all=[];
for(let who=0;who<owners;who++){
 for(const mode of ["r","w"])all.push({op:"acquire",who,mode});
 for(let gen=0;gen<generations;gen++)for(let seq=1;seq<=tickets;seq++)
  for(const op of ["read","write","drop"])all.push({op,who,gen,seq});
}
for(const op of ["stop","finish","restart"])all.push({op});
function next(s,a,mut="none"){
 const n={...s,held:s.held.map(x=>x&&{...x})};
 const cap=s.held[a.who];
 const same=cap&&cap.gen===a.gen&&cap.seq===a.seq;
 switch(a.op){
  case "acquire":
   if((s.phase!=="live"&&!(mut==="admit-draining"&&s.phase==="draining"))||s.issued===tickets||cap)return null;
   if(mut!=="overlap"&&(s.held.some(x=>x?.mode==="w")||(a.mode==="w"&&s.held.some(Boolean))))return null;
   n.issued++;n.held[a.who]={gen:s.gen,seq:n.issued,mode:a.mode};return n;
  case "drop":
   if(!cap||!(same||(mut==="stale-release"&&cap.gen===a.gen)||(mut==="old-generation-release"&&cap.seq===a.seq)))return null;
   n.held[a.who]=null;return n;
  case "read": case "write":
   if(s.phase!=="live"||!cap||!(same||(mut==="stale-access"&&cap.gen===a.gen)))return null;
   if(a.op==="write"){
    if(cap.mode!=="w"&&mut!=="read-write")return null;
    n.writes=Math.min(2,s.writes+1);
   }
   return n;
  case "stop":
   if(s.phase!=="live")return null;n.phase="draining";return n;
  case "finish":
   if(s.phase!=="draining"||(s.held.some(Boolean)&&mut!=="early-finish"))return null;
   n.phase="stopped";return n;
  case "restart":
   if(s.phase!=="stopped"||s.gen===generations-1)return null;
   n.gen++;n.issued=0;n.phase="live";n.writes=0;return n;
  default:throw Error("unknown action");
 }
}
// Check each transition against independent safety predicates, including
// noninterference of rejected stale release and exact owner/ticket matching.
function violation(s,a,n){
 const cap=s.held[a.who];
 const active=n.held.filter(Boolean);
 if(active.some(x=>x.mode==="w")&&active.length!==1)return "exclusive writer overlaps another loan";
 if(active.some(x=>x.gen!==n.gen||x.seq<1||x.seq>n.issued))return "invalid live capability identity";
 if(n.phase==="stopped"&&active.length)return "physical quiescence with outstanding loans";
 if(a.op==="acquire"&&s.phase!=="live")return "new loan after STOP";
 if(["read","write","drop"].includes(a.op)){
  if(!cap||cap.gen!==a.gen||cap.seq!==a.seq)return "stale or foreign capability accepted";
  if(a.op!=="drop"&&s.phase!=="live")return "guest access after STOP";
  if(a.op==="write"&&cap.mode!=="w")return "read loan authorized write";
 }
 if(a.op==="restart"&&(s.phase!=="stopped"||s.held.some(Boolean)))return "restart before quiescence";
 if(a.op==="drop"&&n.held.some((x,i)=>i!==a.who&&JSON.stringify(x)!==JSON.stringify(s.held[i])))return "release changed peer authority";
 return null;
}
function explore(mut){
 const queue=[initial],seen=new Map([[key(initial),{parent:null,action:null}]]);let attempted=0,admitted=0,rejected=0;
 const witness=(s,a)=>{const trace=[a];let at=seen.get(key(s));while(at.parent!==null){trace.push(at.action);at=seen.get(at.parent)}return trace.reverse()};
 for(let i=0;i<queue.length;i++){
  const s=queue[i];
  for(const a of all){attempted++;const n=next(s,a,mut);if(!n){rejected++;continue}admitted++;
   const bad=violation(s,a,n);if(bad)return {states:seen.size,attempted,admitted,rejected,violation:bad,witness:witness(s,a)};
   const k=key(n);if(!seen.has(k)){seen.set(k,{parent:key(s),action:a});queue.push(n)}
  }
 }
 return {states:seen.size,attempted,admitted,rejected,violation:null};
}
// Positive controls plus replay of actually issued/released capabilities,
// rather than only malformed or never-issued ticket attempts.
const acquire=(who,mode)=>({op:"acquire",who,mode});
const cap=(op,who,gen,seq)=>({op,who,gen,seq});
const action=op=>({op});
const controls=[
 ["same-incarnation ABA",[
  [acquire(0,"r"),true],[cap("drop",0,0,1),true],[acquire(0,"w"),true],
  [cap("drop",0,0,1),false],[cap("write",0,0,1),false],
  [cap("write",0,0,2),true],[cap("drop",0,0,2),true]]],
 ["incarnation ABA",[
  [acquire(0,"w"),true],[cap("drop",0,0,1),true],[action("stop"),true],
  [action("finish"),true],[action("restart"),true],[acquire(0,"w"),true],
  [cap("drop",0,0,1),false],[cap("read",0,0,1),false],
  [cap("write",0,1,1),true],[cap("drop",0,1,1),true]]],
 ["drain two readers",[
  [acquire(0,"r"),true],[acquire(1,"r"),true],[cap("read",0,0,1),true],
  [cap("read",1,0,2),true],[cap("write",0,0,1),false],[action("stop"),true],
  [cap("read",0,0,1),false],[action("finish"),false],[action("restart"),false],
  [cap("drop",0,0,1),true],[action("finish"),false],[cap("drop",1,0,2),true],
  [action("finish"),true],[action("restart"),true],[acquire(1,"w"),true],
  [cap("write",1,1,1),true]]],
 ["owner isolation and ticket cap",[
  [acquire(0,"r"),true],[cap("drop",1,0,1),false],[acquire(1,"w"),false],
  [cap("drop",0,0,1),true],[acquire(1,"w"),true],[cap("drop",1,0,2),true],
  [acquire(0,"r"),true],[cap("drop",0,0,3),true],[acquire(0,"r"),false]]]
];
let directedChecks=0;
for(const [name,trace] of controls){
 let state=initial;
 for(const [a,want] of trace){
  const before=key(state),n=next(state,a);
  if(Boolean(n)!==want||key(state)!==before)throw Error("directed control failed: "+name+" "+JSON.stringify(a));
  if(n){const v=violation(state,a,n);if(v)throw Error(v);state=n}
  directedChecks++;
 }
}
const reference=explore("none");
if(reference.violation)throw Error(JSON.stringify(reference));
const mutants={};
for(const mut of ["overlap","admit-draining","stale-release","old-generation-release","stale-access","read-write","early-finish"]){
 const r=explore(mut);if(!r.violation)throw Error("undetected mutant "+mut);mutants[mut]=r;
}
console.log(JSON.stringify({scope:"bounded abstract candidate only; backend NOT_EXECUTED",reference,directedChecks,mutants},null,2));
