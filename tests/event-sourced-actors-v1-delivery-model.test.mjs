// Bounded abstract state model; not actual SQLite or compiled guest proof.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyDeliveryModel(){
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),clone=s=>JSON.parse(JSON.stringify(s)),check=(c,m)=>{if(!c)throw Error(m)};
 const initial={epoch:1,floor:0,lease:null,acks:0,cursor:0,state:0};
 function step(s,a,bug=""){
   const n=clone(s);
   if(a.kind==="rotate"){n.epoch++;return [n,"rotated"]}
   if(a.epoch!==s.epoch&&bug!=="stale_epoch")return [n,"stale_epoch"];
   if(a.kind==="project"){
     if(a.expected!==s.cursor||a.next!==s.cursor+1||a.next>2){if(bug==="skip")n.cursor=a.next;return [n,"conflict"]}
     if(a.crash){if(bug==="torn")n.cursor=a.next;return [n,"crash"]}
     n.cursor=a.next;n.state=a.next*10;return [n,"projected"];
   }
   if(a.now<s.floor&&bug!=="clock")return [n,"clock_regression"];
   n.floor=a.now;const old=s.lease;
   if(a.kind==="claim"){
     if(old?.acked)return [n,"acknowledged"];
     if(old&&a.now<old.deadline&&bug!=="early")return [n,"busy"];
     n.lease={owner:a.owner,epoch:a.epoch,generation:(old?.generation??0)+1,deadline:a.now+2,acked:false};
     return [n,"claimed"];
   }
   if(!old||old.owner!==a.owner||old.epoch!==a.epoch||old.generation!==a.generation)return [n,"stale_lease"];
   if(a.now>=old.deadline&&bug!=="expired")return [n,"expired"];
   if(old.acked)return [n,"duplicate"];
   n.lease.acked=true;n.acks++;return [n,"acknowledged"];
 }
 function verify(s,a,n,status){
   check(n.floor>=s.floor,"clock floor regressed");
   check(n.acks<=1,"duplicate delivery acknowledgement");
   check(n.cursor>=s.cursor&&n.cursor<=2&&n.state===n.cursor*10,"projection torn or skipped");
   if(a.kind==="rotate")return;
   if(a.epoch!==s.epoch){check(status==="stale_epoch"&&eq(s,n),"stale epoch");return}
   if(a.kind==="project"){
     if(a.expected!==s.cursor||a.next!==s.cursor+1||a.next>2||a.crash)check(eq(s,n),"failed projection changed state");return;
   }
   if(a.now<s.floor){check(status==="clock_regression"&&eq(s,n),"rollback clock");return}
   if(a.kind==="claim"&&s.lease&&!s.lease.acked&&a.now<s.lease.deadline)check(status==="busy"&&eq(s.lease,n.lease),"early reclaim");
   if(a.kind==="complete"&&s.lease&&a.now>=s.lease.deadline)check(n.acks===s.acks,"expired completion");
   if(n.acks>s.acks)check(a.kind==="complete"&&s.lease&&s.lease.owner===a.owner&&s.lease.epoch===a.epoch&&s.lease.generation===a.generation&&a.now<s.lease.deadline,"invalid ACK");
 }
 let layer=[initial],seen=new Set([JSON.stringify(initial)]),transitions=0;
 for(let depth=0;depth<5;depth++){const next=[];for(const s of layer){
   const acts=[];if(s.epoch<3)acts.push({kind:"rotate"});
   for(const epoch of [s.epoch,s.epoch-1]){for(const now of [s.floor,Math.max(0,s.floor-1),s.floor+2])for(const owner of ["a","b"]){acts.push({kind:"claim",epoch,now,owner});for(const generation of [s.lease?.generation??1,(s.lease?.generation??1)+1])acts.push({kind:"complete",epoch,now,owner,generation})}
   for(const expected of [s.cursor,s.cursor+1])for(const next of [s.cursor+1,s.cursor+2])for(const crash of [true,false])acts.push({kind:"project",epoch,expected,next,crash});}
   for(const a of acts){const [n,status]=step(s,a);verify(s,a,n,status);transitions++;const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);next.push(n)}}}layer=next}
 const claim={kind:"claim",epoch:1,owner:"a",now:1},[leased]=step(initial,claim);
 const controls=[["early",leased,{...claim,owner:"b",now:2}],["expired",leased,{kind:"complete",epoch:1,owner:"a",now:3,generation:1}],["clock",leased,{...claim,now:0}],["stale_epoch",leased,{...claim,epoch:0,now:3}],["torn",initial,{kind:"project",epoch:1,expected:0,next:1,crash:true}],["skip",initial,{kind:"project",epoch:1,expected:0,next:2,crash:false}]];
 let detected=0;for(const [bug,s,a] of controls)try{const [n,status]=step(s,a,bug);verify(s,a,n,status)}catch{detected++}
 check(detected===controls.length,"mutant escaped");return {depth:5,states:seen.size,transitions,detected};
}
test('delivery deadline, generation and projection CAS safety',()=>{const result=verifyDeliveryModel();assert.deepEqual(result,{"depth":5,"states":850,"transitions":20333,"detected":6});console.log(JSON.stringify(result));});
