// Full Atto only. Bounded abstract ownership and allocation model; not a compiled guest or implementation proof.
// owner: 0 caller, 1 index, 2 destroyed. Exclusive abstract index; no concurrency claim.
function verify(mutant = "") {
  const ticks = [0, -1, 0, 1], limit = 3;
  const start = {slots: [], owner: [0,0,0,0], cap: 0, loans: 0, closed: false};
  const key = s => JSON.stringify(s);
  const fail = m => { throw new Error(m); };
  const same = (a,b) => key(a) === key(b);
  const actions = [
    ...ticks.flatMap((_,id)=>[{op:"insert",id,oom:false},{op:"insert",id,oom:true},{op:"drop",id}]),
    ...ticks.map((_,i)=>({op:"remove",i})),
    {op:"borrow"},{op:"release"},{op:"close"}
  ];
  function step(s,a) {
    const t = JSON.parse(key(s)); let ok = false;
    switch(a.op) {
      case "insert": {
        if(s.closed || (s.loans && mutant!=="borrow-write") || s.owner[a.id]!==0 || s.slots.length===limit) break;
        if(s.slots.length===s.cap) {
          if(a.oom) { if(mutant==="oom-consume") t.owner[a.id]=1; break; }
          t.cap=Math.min(limit,Math.max(1,s.cap*2));
        }
        let p=0; while(p<t.slots.length && (mutant==="unstable" ? ticks[t.slots[p]]<ticks[a.id] : ticks[t.slots[p]]<=ticks[a.id])) p++;
        t.slots.splice(p,0,a.id); t.owner[a.id]=1; ok=true; break;
      }
      case "remove": {
        if(s.closed || s.loans || a.i>=s.slots.length) break;
        const [id]=t.slots.splice(a.i,1); t.owner[id]=mutant==="remove-drop"?2:0; ok=true; break;
      }
      case "drop":
        if(s.owner[a.id]===0) { t.owner[a.id]=2; ok=true; } break;
      case "borrow":
        if(!s.closed && s.loans<2) {t.loans++;ok=true;} break;
      case "release":
        if(s.loans>0) {t.loans--;ok=true;} break;
      case "close":
        if(!s.closed && (!s.loans || mutant==="close-borrow")) {
          for(const id of t.slots) t.owner[id]=2;
          t.slots=[];t.cap=0;t.closed=true;ok=true;
        } break;
    }
    return {t,ok};
  }
  function check(s,a,t,ok) {
    if(t.slots.length>t.cap || t.cap>limit || t.loans<0 || t.loans>2 || (t.closed&&(t.slots.length||t.cap||t.loans))) fail("resource bounds");
    if(new Set(t.slots).size!==t.slots.length || t.slots.some((id,i)=>i>0&&ticks[t.slots[i-1]]>ticks[id])) fail("unique sorted slots");
    for(let id=0;id<ticks.length;id++) {
      if((t.owner[id]===1)!==t.slots.includes(id) || (s.owner[id]===2&&t.owner[id]!==2)) fail("linear owner");
    }
    let allowed=false;
    switch(a.op) {
      case "insert": allowed=!s.closed&&!s.loans&&s.owner[a.id]===0&&s.slots.length<limit&&(s.slots.length<s.cap||!a.oom); break;
      case "remove": allowed=!s.closed&&!s.loans&&a.i<s.slots.length; break;
      case "drop": allowed=s.owner[a.id]===0; break;
      case "borrow": allowed=!s.closed&&s.loans<2; break;
      case "release": allowed=s.loans>0; break;
      case "close": allowed=!s.closed&&!s.loans; break;
    }
    if(ok!==!!allowed) fail("admission");
    if(!ok) {if(!same(s,t)) fail("failure atomicity");return;}
    const expected=JSON.parse(key(s));
    if(a.op==="insert") {
      const before=s.slots.filter(id=>ticks[id]<=ticks[a.id]);
      const after=s.slots.filter(id=>ticks[id]>ticks[a.id]);
      expected.slots=[...before,a.id,...after]; expected.owner[a.id]=1;
      if(t.cap<s.cap || t.cap<t.slots.length || (s.slots.length<s.cap&&t.cap!==s.cap)) fail("capacity transition");
      expected.cap=t.cap;
    } else if(a.op==="remove") {
      expected.owner[s.slots[a.i]]=0; expected.slots=s.slots.filter((_,i)=>i!==a.i);
    } else if(a.op==="drop") expected.owner[a.id]=2;
    else if(a.op==="borrow") expected.loans++;
    else if(a.op==="release") expected.loans--;
    else if(a.op==="close") {expected.closed=true;expected.cap=0;expected.slots=[];for(const id of s.slots)expected.owner[id]=2;}
    if(!same(t,expected)) fail("operation refinement");
  }
  const queue=[start], seen=new Set([key(start)]), witnesses=new Set(); let transitions=0;
  for(let i=0;i<queue.length;i++) for(const a of actions) {
    const s=queue[i],{t,ok}=step(s,a);check(s,a,t,ok);transitions++;
    if(a.op==="insert"&&ok&&s.slots.some(id=>ticks[id]===ticks[a.id])) witnesses.add("duplicate");
    if(a.op==="insert"&&!ok&&a.oom&&!s.closed&&!s.loans&&s.owner[a.id]===0&&s.slots.length===s.cap&&s.cap<limit) witnesses.add("oom");
    if(a.op==="remove"&&ok) witnesses.add("remove");
    if(a.op==="close"&&ok&&s.slots.length) witnesses.add("close-owned");
    if(a.op==="insert"&&!ok&&s.loans&&s.owner[a.id]===0&&s.slots.length<limit) witnesses.add("loan-denial");
    if(!seen.has(key(t))) {seen.add(key(t));queue.push(t);}
  }
  if(witnesses.size!==5) fail("vacuous coverage");
  return {states:seen.size,transitions,witnesses:[...witnesses].sort()};
}

function main() {
 const result=verify();
 const controls=["unstable","oom-consume","borrow-write","remove-drop","close-borrow"];
 for(const mutation of controls) {
   let caught=false;try{verify(mutation);}catch(e){caught=true;}
   if(!caught)throw new Error("undetected mutation: "+mutation);
 }
 return {...result,mutationControls:controls.length,evidence:"BOUNDED_ABSTRACT_MODEL_ONLY"};
}
console.log(JSON.stringify(main()));
