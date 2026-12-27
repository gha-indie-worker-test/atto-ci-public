#!/usr/bin/env node
// Differential ordering oracle. Not a physical-release attestation or .atto execution.
import {readFileSync} from "node:fs";
function validate(trace) {
  const fail = why => {throw Error("BAD_TRACE: " + why);};
  if (trace?.schema !== "attolang.supervisor.differential_trace.v1" ||
      trace.scenario !== "nested_supervisor_crash_while_data_inflight" ||
      !["reference","java","llvm","net","wasm","forge"].includes(trace.backend) ||
      trace.execution_class !== (trace.backend === "reference" ?
        "SYNTHETIC_REFERENCE" : "UNVERIFIED_BACKEND_TRACE") ||
      Object.keys(trace).sort().join(",") !==
        "backend,events,execution_class,scenario,schema") fail("schema/false certification");
  if (!Array.isArray(trace.events) || trace.events.length < 10 ||
      trace.events.length > 4096) fail("event count");
  const known=new Map(),latest=new Map(),tickets=new Map(),notices=new Map(),faults=new Set();
  const noticeByFailure=new Map();
  const key=(a,g)=>a+"@"+g;
  const validIdentity=e=>typeof e.actor==="string"&&/^[a-z0-9_]+$/.test(e.actor)&&
    e.actor!=="root"&&Number.isSafeInteger(e.generation)&&e.generation>0;
  const inc=e=>{if(!validIdentity(e))fail("bad identity");
    const x=known.get(key(e.actor,e.generation));if(!x)fail("unknown epoch");return x;};
  function below(child,parent) {
    let x=child,depth=0;
    while(x?.parentKey) {
      if(++depth>64)fail("lineage cycle");
      if(x.parentKey===parent.key)return true;
      x=known.get(x.parentKey);
      if(!x)fail("missing ancestor");
    }
    return false;
  }
  let seq=0,firstFence=Infinity,sibling=false,restarts=0;
  // In a real runtime, terminal FAIL and ancestor DATA fence are published
  // by one CONTROL ledger operation. The trace expands them into two
  // observations but MUST NOT allow a DATA admit, child publish or decision
  // to interleave between them.
  let awaitingFence = null;
  for(const e of trace.events) {
    if(!Number.isSafeInteger(e.seq)||e.seq<=seq)fail("nonmonotonic sequence");
    seq=e.seq;
    const expectedFence=awaitingFence !== null;
    if(expectedFence) {
      if(e.kind !== "FENCE" || e.actor !== awaitingFence.actor ||
         e.generation !== awaitingFence.generation) {
        fail("terminal failure and ancestor fence must be atomic");
      }
      awaitingFence = null;
    }
    switch(e.kind) {
      case "PUBLISH": {
        if(!validIdentity(e)||known.has(key(e.actor,e.generation)))fail("bad identity");
        const parent=e.parent==="root"?null:latest.get(e.parent);
        if(e.parent!=="root"&&(!parent||parent.fenced||parent.retired))fail("fenced parent");
        const old=latest.get(e.actor);
        if(old) {
          const oldParent=old.parentKey?known.get(old.parentKey)?.actor:"root";
          if(e.parent!==oldParent)fail("unauthorized restart reparent");
          if(e.generation<=old.generation||!old.retired||!old.released)
            fail("restart before physical release");
          for(const c of known.values())if(below(c,old)&&!c.released)fail("orphan descendant");
          // A missing notice is not equivalent to an acknowledged notice.
          if(faults.has(old.key)&&!notices.get(noticeByFailure.get(old.key))?.acked)
            fail("unacknowledged supervisor restart");
          for(const c of known.values())if(below(c,old)&&faults.has(c.key)&&
              !notices.get(noticeByFailure.get(c.key))?.acked)
            fail("unacknowledged descendant restart");
          restarts++;
        }
        const node={key:key(e.actor,e.generation),actor:e.actor,
          generation:e.generation,parentKey:parent?.key??null,
          fenced:false,retired:false,released:false};
        known.set(node.key,node);latest.set(e.actor,node);break;
      }
      case "DATA_ADMIT": {
        const x=inc(e);
        if(x.fenced||x.retired||latest.get(e.actor)!==x)fail("post-fence DATA");
        if(typeof e.ticket!=="string"||!e.ticket||tickets.has(e.ticket))fail("DATA replay");
        tickets.set(e.ticket,{actor:x,settled:false});break;
      }
      case "DATA_SETTLE": {
        const p=tickets.get(e.ticket);
        if(!p||p.actor!==inc(e)||p.settled||
           !["processed","aborted"].includes(e.outcome))fail("unaccounted DATA");
        p.settled=true;
        if(e.actor==="b1"&&e.outcome==="processed"&&e.seq>firstFence&&
           !p.actor.fenced&&!p.actor.retired&&latest.get(e.actor)===p.actor)sibling=true;
        break;
      }
      case "FAIL": {
        const x=inc(e);
        if(x.retired||faults.has(x.key)||
           !["PANIC","RAISE","UNCAUGHT_THROW","STACK_OVERFLOW"].includes(e.failure_kind))
          fail("forged terminal");
        // In this DATA-inflight scenario, an inherited fence does not cancel
        // a failure already in flight. Require an unsettled pre-fence ticket.
        if(x.fenced&&![...tickets.values()].some(p=>p.actor===x&&!p.settled))
          fail("fenced failure without inflight DATA");
        faults.add(x.key);
        awaitingFence = {actor:e.actor,generation:e.generation};
        break;
      }
      case "FENCE": {
        const x=inc(e);
        if(!expectedFence||!faults.has(x.key))fail("unauthorized fence");
        firstFence=Math.min(firstFence,e.seq);
        for(const c of known.values())if(c===x||below(c,x))c.fenced=true;
        break;
      }
      case "CONTROL_NOTICE": {
        const x=inc(e);
        if(!faults.has(x.key)||typeof e.notice!=="string"||!e.notice.trim()||
           notices.has(e.notice)||e.controller!=="root")fail("forged notice");
        if(noticeByFailure.has(x.key))fail("duplicate terminal notice for epoch");
        noticeByFailure.set(x.key,e.notice);
        notices.set(e.notice,{failed:x.key,controller:e.controller,decided:false,acked:false});
        break;
      }
      case "RETIRE": {
        const x=inc(e);if(!x.fenced||x.retired)fail("unfenced retirement");
        x.retired=true;break;
      }
      case "PHYSICAL_RELEASE": {
        const x=inc(e);
        if(!x.retired||x.released||e.active_loans!==0||
           typeof e.receipt_source!=="string"||!e.receipt_source.trim())fail("unsafe physical receipt");
        for(const p of tickets.values())if(p.actor===x&&!p.settled)fail("outstanding DATA");
        for(const c of known.values())if(below(c,x)&&!c.released)
          fail("physical release before descendant release");
        x.released=true;break;
      }
      case "DECISION": {
        const n=notices.get(e.notice);
        if(!n||n.decided||n.controller!==e.controller||e.decision!=="restart")
          fail("forged decision");
        n.decided=true;break;
      }
      case "CONTROL_ACK": {
        const n=notices.get(e.notice);
        if(!n||!n.decided||n.acked||n.controller!==e.controller)fail("stale ACK");
        n.acked=true;break;
      }
      default:fail("unknown event");
    }
  }
  if(awaitingFence !== null)fail("terminal failure never fenced");
  if([...tickets.values()].some(p=>!p.settled)||
     [...faults].some(f=>![...notices.values()].some(n=>n.failed===f&&n.acked))||
     !sibling||!restarts)fail("missing terminal/sibling/restart witness");
  return {events:trace.events.length,restarts,classification:"ORDERING_ONLY_NOT_CERTIFIED"};
}
const reference=JSON.parse(readFileSync(new URL("./nested_supervisor_crash.trace.reference.json",import.meta.url),"utf8"));
const positive=validate(reference);
const mutations=[
  t=>t.execution_class="CERTIFIED",
  t=>t.events[17].actor="a1",
  t=>t.events[15].generation=1,
  t=>t.events.splice(12,1),
  t=>t.events[14].kind="PUBLISH",
  t=>t.events[10].active_loans=1,
  t=>t.events[7].controller="s2",
  t=>t.events[8].ticket="unreserved",
  t=>t.events[16].parent="s2",
  t=>t.events.splice(14,1),
  t=>t.events[2].generation=0,
  t=>{t.events.splice(17,0,{kind:"DATA_ADMIT",actor:"a1",generation:2,ticket:"fake"});t.events.forEach((e,i)=>e.seq=i+1);},
  t=>{t.events.splice(6,0,{kind:"DATA_ADMIT",actor:"a1",generation:2,ticket:"between-fail-and-fence"});t.events.forEach((e,i)=>e.seq=i+1);}
];
for(const edit of mutations) {
  const altered=JSON.parse(JSON.stringify(reference));
  edit(altered);
  let rejected=false;try{validate(altered);}catch{rejected=true;}
  if(!rejected)throw Error("unsafe trace mutation accepted");
}
// Complete, integer-sequenced traces exercise the intended semantic guards,
// rather than failing merely because a sequence number is malformed.
const targetedMutations=[
  ["duplicate terminal notice for epoch", t=>{
    t.events.splice(8,0,{...t.events[7],notice:"n-duplicate"});
    t.events.splice(16,0,{kind:"DECISION",notice:"n-duplicate",controller:"root",decision:"restart"},
      {kind:"CONTROL_ACK",notice:"n-duplicate",controller:"root"});
  }],
  ["forged notice", t=>{for(const e of t.events)if(e.notice==="n-s1")e.notice="";}],
  ["forged notice", t=>{for(const e of t.events)if(e.notice==="n-s1")e.notice=" ";}],
  ["terminal failure and ancestor fence must be atomic", t=>{
    t.events.splice(6,0,{kind:"DATA_ADMIT",actor:"a1",generation:2,ticket:"gap"});
  }],
  ["post-fence DATA", t=>{
    t.events.splice(17,0,{kind:"DATA_ADMIT",actor:"a1",generation:2,ticket:"stale"});
  }],
  ["unacknowledged supervisor restart", t=>{
    const control=t.events.filter(e=>["CONTROL_NOTICE","DECISION","CONTROL_ACK"].includes(e.kind));
    t.events=t.events.filter(e=>!control.includes(e));
    t.events.splice(t.events.length-2,0,...control);
  }],
  ["bad identity", t=>{t.events.find(e=>e.kind==="DATA_SETTLE").generation="2";}],
  ["bad identity", t=>{t.events.find(e=>e.kind==="DATA_SETTLE").actor=["a1"];}],
  ["missing terminal/sibling/restart witness", t=>{
    t.events.find(e=>e.kind==="PUBLISH"&&e.actor==="b1").parent="s1";
    const admit=t.events.splice(17,1)[0];const settle=t.events.splice(17,1)[0];
    t.events.splice(5,0,admit);
    t.events.splice(9,0,settle,{kind:"RETIRE",actor:"b1",generation:4},
      {kind:"PHYSICAL_RELEASE",actor:"b1",generation:4,active_loans:0,receipt_source:"synthetic"});
  }]
];
for(const [reason,edit] of targetedMutations) {
  const altered=JSON.parse(JSON.stringify(reference));
  edit(altered); altered.events.forEach((e,i)=>e.seq=i+1);
  let actual;try{validate(altered);}catch(e){actual=e.message;}
  if(actual!=="BAD_TRACE: "+reason)throw Error("wrong rejection: "+reason+" => "+actual);
}
// Exhaustively permute the five restart observations after physical release.
// The reference requires notice -> decision -> ACK -> parent publish -> child publish.
function* permutations(items) {
  if(!items.length){yield [];return;}
  for(let i=0;i<items.length;i++)
    for(const rest of permutations(items.filter((_,j)=>j!==i)))yield [items[i],...rest];
}
const restartKinds=new Set(["CONTROL_NOTICE","DECISION","CONTROL_ACK"]);
const restartEvent=e=>restartKinds.has(e.kind)||(e.kind==="PUBLISH"&&e.generation>=5);
const moving=reference.events.filter(restartEvent);
if(moving.length!==5)throw Error("unexpected restart fixture");
let orders=0,acceptedOrders=0;
for(const order of permutations(moving)) {
  const t=JSON.parse(JSON.stringify(reference));
  t.events=t.events.filter(e=>!restartEvent(e));
  t.events.splice(t.events.length-2,0,...order.map(e=>({...e})));
  t.events.forEach((e,i)=>e.seq=i+1);
  let accepted=false;try{validate(t);accepted=true;}catch(e){
    if(!e.message.startsWith("BAD_TRACE: "))throw e;
  }
  const expected=order.every((e,i)=>e===moving[i]);
  if(accepted!==expected)throw Error("restart ordering mismatch");
  orders++;if(accepted)acceptedOrders++;
}
if(orders!==120||acceptedOrders!==1)throw Error("incomplete restart permutation coverage");
// A later legitimate failure of the same logical actor has a fresh notice.
const reincarnated=JSON.parse(JSON.stringify(reference));
reincarnated.events.push(
  {kind:"FAIL",actor:"s1",generation:5,failure_kind:"PANIC"},
  {kind:"FENCE",actor:"s1",generation:5},
  {kind:"CONTROL_NOTICE",actor:"s1",generation:5,controller:"root",notice:"n-s1-next"},
  {kind:"RETIRE",actor:"a1",generation:6},
  {kind:"PHYSICAL_RELEASE",actor:"a1",generation:6,active_loans:0,receipt_source:"synthetic"},
  {kind:"RETIRE",actor:"s1",generation:5},
  {kind:"PHYSICAL_RELEASE",actor:"s1",generation:5,active_loans:0,receipt_source:"synthetic"},
  {kind:"DECISION",notice:"n-s1-next",controller:"root",decision:"restart"},
  {kind:"CONTROL_ACK",notice:"n-s1-next",controller:"root"},
  {kind:"PUBLISH",actor:"s1",generation:7,parent:"root"},
  {kind:"PUBLISH",actor:"a1",generation:8,parent:"s1"}
);
reincarnated.events.forEach((e,i)=>e.seq=i+1);
if(validate(reincarnated).restarts!==4)throw Error("second generation recovery rejected");
// A descendant may fail while pre-fence DATA is still in flight. In this
// projection root is the controller; delivery reassignment is out of scope.
const nestedFailure=(t=>{t.events.splice(8,0,{kind:"FAIL",actor:"a1",generation:2,failure_kind:"RAISE"},{kind:"FENCE",actor:"a1",generation:2},{kind:"CONTROL_NOTICE",actor:"a1",generation:2,controller:"root",notice:"n-a1"});const i=t.events.findIndex(e=>e.kind==="PUBLISH"&&e.generation===5);t.events.splice(i,0,{kind:"DECISION",notice:"n-a1",controller:"root",decision:"restart"},{kind:"CONTROL_ACK",notice:"n-a1",controller:"root"});t.events.forEach((e,i)=>e.seq=i+1);return t;})(JSON.parse(JSON.stringify(reference)));
if(validate(nestedFailure).restarts!==2)throw Error("nested failure positive rejected");
const nestedMutations=[
  ["fenced failure without inflight DATA", t=>{
    const i=t.events.findIndex(e=>e.kind==="DATA_SETTLE"&&e.actor==="a1");
    const [settle]=t.events.splice(i,1);
    t.events.splice(t.events.findIndex(e=>e.kind==="FAIL"&&e.actor==="a1"),0,settle);
  }],
  ["unauthorized fence", t=>{
    const i=t.events.findIndex(e=>e.kind==="FENCE"&&e.actor==="a1");
    t.events.splice(i+1,0,{...t.events[i]});
  }],
  ["unacknowledged descendant restart", t=>{
    const i=t.events.findIndex(e=>e.kind==="CONTROL_ACK"&&e.notice==="n-a1");
    const [ack]=t.events.splice(i,1);
    t.events.splice(t.events.length-2,0,ack);
  }],
  ["physical release before descendant release", t=>{
    const i=t.events.findIndex(e=>e.kind==="PHYSICAL_RELEASE"&&e.actor==="a1");
    const [release]=t.events.splice(i,1);
    t.events.splice(t.events.findIndex(e=>e.kind==="PHYSICAL_RELEASE"&&e.actor==="s1")+1,0,release);
  }],
  ["unsafe physical receipt", t=>{t.events.find(e=>e.kind==="PHYSICAL_RELEASE").receipt_source=" ";}]
];
for(const [reason,edit] of nestedMutations) {
  const t=JSON.parse(JSON.stringify(nestedFailure));edit(t);t.events.forEach((e,i)=>e.seq=i+1);
  let actual;try{validate(t);}catch(e){actual=e.message;}
  if(actual!=="BAD_TRACE: "+reason)throw Error("wrong nested rejection: "+reason+" => "+actual);
}
// After all physical releases, decisions and ACKs for distinct notices can
// interleave freely, but each decision must precede its own ACK.
const operations=nestedFailure.events.filter(e=>e.kind==="DECISION"||e.kind==="CONTROL_ACK");
let nestedOrders=0,nestedAccepted=0;
for(const order of permutations(operations)) {
  const t=JSON.parse(JSON.stringify(nestedFailure));
  t.events=t.events.filter(e=>e.kind!=="DECISION"&&e.kind!=="CONTROL_ACK");
  t.events.splice(t.events.findIndex(e=>e.kind==="PUBLISH"&&e.generation===5),0,...order.map(e=>({...e})));
  t.events.forEach((e,i)=>e.seq=i+1);
  const expected=["n-s1","n-a1"].every(n=>order.findIndex(e=>e.notice===n&&e.kind==="DECISION")<order.findIndex(e=>e.notice===n&&e.kind==="CONTROL_ACK"));
  let accepted=false;try{validate(t);accepted=true;}catch(e){if(!e.message.startsWith("BAD_TRACE: "))throw e;}
  if(accepted!==expected)throw Error("nested decision ordering mismatch");
  nestedOrders++;if(accepted)nestedAccepted++;
}
if(nestedOrders!==24||nestedAccepted!==6)throw Error("incomplete nested decision permutation coverage");
// Two independently failing children under a fenced parent. Each child has
// its own admitted DATA, physical release and terminal CONTROL receipt.
// The bounded fixture has a trusted root and no controller reassignment.
const twoChildren=JSON.parse(JSON.stringify(nestedFailure));
function insertBefore(t,predicate,...events) {
  const i=t.events.findIndex(predicate);
  if(i<0)throw Error("missing fixture insertion point");
  t.events.splice(i,0,...events);
}
const isParentFailure=e=>e.kind==="FAIL"&&e.actor==="s1";
insertBefore(twoChildren,isParentFailure,
  {kind:"PUBLISH",actor:"a2",generation:9,parent:"s1"},
  {kind:"DATA_ADMIT",actor:"a2",generation:9,ticket:"t-a2"});
insertBefore(twoChildren,e=>e.kind==="DATA_SETTLE"&&e.actor==="a1",
  {kind:"FAIL",actor:"a2",generation:9,failure_kind:"UNCAUGHT_THROW"},
  {kind:"FENCE",actor:"a2",generation:9},
  {kind:"CONTROL_NOTICE",actor:"a2",generation:9,controller:"root",notice:"n-a2"});
insertBefore(twoChildren,e=>e.kind==="PHYSICAL_RELEASE"&&e.actor==="s1",
  {kind:"DATA_SETTLE",actor:"a2",generation:9,ticket:"t-a2",outcome:"aborted"},
  {kind:"RETIRE",actor:"a2",generation:9},
  {kind:"PHYSICAL_RELEASE",actor:"a2",generation:9,active_loans:0,receipt_source:"synthetic"});
insertBefore(twoChildren,e=>e.kind==="PUBLISH"&&e.actor==="s1"&&e.generation===5,
  {kind:"DECISION",notice:"n-a2",controller:"root",decision:"restart"},
  {kind:"CONTROL_ACK",notice:"n-a2",controller:"root"});
insertBefore(twoChildren,e=>e.kind==="DATA_ADMIT"&&e.actor==="b1",
  {kind:"PUBLISH",actor:"a2",generation:10,parent:"s1"});
twoChildren.events.forEach((e,i)=>e.seq=i+1);
if(validate(twoChildren).restarts!==3)throw Error("two-child recovery rejected");
const twoChildMutations=[
  ["unaccounted DATA",t=>{t.events.find(e=>e.kind==="DATA_SETTLE"&&e.actor==="a2").ticket="t-a1";}],
  ["forged notice",t=>{t.events.find(e=>e.kind==="CONTROL_NOTICE"&&e.actor==="a2").notice="n-a1";}],
  ["unacknowledged descendant restart",t=>{const i=t.events.findIndex(e=>e.kind==="CONTROL_ACK"&&e.notice==="n-a2");const [ack]=t.events.splice(i,1);t.events.push(ack);}],
  ["physical release before descendant release",t=>{const i=t.events.findIndex(e=>e.kind==="PHYSICAL_RELEASE"&&e.actor==="a2");const [rel]=t.events.splice(i,1);t.events.splice(t.events.findIndex(e=>e.kind==="PHYSICAL_RELEASE"&&e.actor==="s1")+1,0,rel);}],
  ["stale ACK",t=>{const i=t.events.findIndex(e=>e.kind==="CONTROL_ACK"&&e.notice==="n-a2");t.events.splice(i+1,0,{...t.events[i]});}],
  ["post-fence DATA",t=>{insertBefore(t,e=>e.kind==="DATA_ADMIT"&&e.actor==="b1",{kind:"DATA_ADMIT",actor:"a2",generation:9,ticket:"stale-a2"});}]
];
for(const [reason,edit] of twoChildMutations) {
  const t=JSON.parse(JSON.stringify(twoChildren));edit(t);t.events.forEach((e,i)=>e.seq=i+1);
  let actual;try{validate(t);}catch(e){actual=e.message;}
  if(actual!=="BAD_TRACE: "+reason)throw Error("wrong two-child rejection: "+reason+" => "+actual);
}
// All 6! orderings of three independent decision/ACK pairs, after physical
// release and before parent publication. Exactly 6!/2^3 are valid.
const threePairs=twoChildren.events.filter(e=>e.kind==="DECISION"||e.kind==="CONTROL_ACK");
let multiOrders=0,multiAccepted=0;
for(const order of permutations(threePairs)) {
  const t=JSON.parse(JSON.stringify(twoChildren));
  t.events=t.events.filter(e=>e.kind!=="DECISION"&&e.kind!=="CONTROL_ACK");
  insertBefore(t,e=>e.kind==="PUBLISH"&&e.actor==="s1"&&e.generation===5,...order.map(e=>({...e})));
  t.events.forEach((e,i)=>e.seq=i+1);
  const expected=["n-s1","n-a1","n-a2"].every(n=>order.findIndex(e=>e.notice===n&&e.kind==="DECISION")<order.findIndex(e=>e.notice===n&&e.kind==="CONTROL_ACK"));
  let accepted=false;try{validate(t);accepted=true;}catch(e){if(!e.message.startsWith("BAD_TRACE: "))throw e;}
  if(accepted!==expected)throw Error("three-pair decision ordering mismatch");
  multiOrders++;if(accepted)multiAccepted++;
}
if(multiOrders!==720||multiAccepted!==90)throw Error("incomplete three-pair coverage");
// Backend-tagged synthetic copies remain explicitly unverified traces.
for(const backend of ["java","llvm","net","wasm","forge"]) {
  const t=JSON.parse(JSON.stringify(twoChildren));t.backend=backend;t.execution_class="UNVERIFIED_BACKEND_TRACE";
  if(validate(t).classification!=="ORDERING_ONLY_NOT_CERTIFIED")throw Error("backend evidence misclassified");
}
console.log("PASS two-child supervisor trace: events="+twoChildren.events.length+" mutations="+twoChildMutations.length+" orders="+multiOrders+" accepted="+multiAccepted+" backend_profiles=5 UNVERIFIED");
console.log("PASS nested supervisor trace: events="+nestedFailure.events.length+" mutations="+nestedMutations.length+" orders="+nestedOrders+" accepted="+nestedAccepted);
console.log("PASS supervisor differential trace: events="+positive.events+
  " mutations="+(mutations.length+targetedMutations.length)+" restart_orders="+orders+
  " accepted_orders="+acceptedOrders+" reincarnation_events="+reincarnated.events.length+
  " status="+positive.classification);
if(process.argv[2])console.log(JSON.stringify(validate(JSON.parse(readFileSync(process.argv[2],"utf8")))));
