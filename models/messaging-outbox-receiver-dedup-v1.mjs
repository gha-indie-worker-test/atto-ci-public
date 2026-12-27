// Bounded reference: two message IDs, two payloads, two sender epochs; atomic sender and receiver transactions assumed. No external-effect or network liveness proof.
function outbox(){
const initial={epoch:1,active:true,log:[0,0],out:[0,0],inbox:[0,0],effects:0,wire:[0,0],ack:[0,0]};
const actions=[{k:"crash"},{k:"recover"},{k:"inspect"}];
for(let i=0;i<2;i++){for(let p=1;p<=2;p++)actions.push({k:"append",i,p});for(let e=1;e<=2;e++)for(let p=1;p<=2;p++)actions.push({k:"send",i,e,p},{k:"receive",i,e,p},{k:"settle",i,e,p});actions.push({k:"drop",i},{k:"dropAck",i});}
function step(s,a,m){let t=JSON.parse(JSON.stringify(s)),r="deny";const {k,i,e,p}=a;
switch(k){
case "append":if(s.active){if(s.log[i]===p)r="replay";else if(!s.log[i]){t.log[i]=p;t.out[i]=m==="missing_outbox"?0:1;r="append";}}break;
case "send":if(s.active&&e===s.epoch&&s.out[i]===1&&p===s.log[i]&&!s.wire[i]){t.wire[i]=e*10+p;r="send";}break;
case "receive":if(s.wire[i]===e*10+p){t.wire[i]=0;if(!s.inbox[i]||m==="repeat_effect"){t.inbox[i]=p;t.effects+=p;r="apply";}else if(s.inbox[i]===p)r="dedup";if(r!=="deny")t.ack[i]=e*10+p;}break;
case "settle":if(s.active&&(e===s.epoch||m==="stale_settle")&&s.out[i]===1&&p===s.log[i]&&(s.ack[i]===e*10+p||m==="no_receipt")){t.out[i]=2;t.ack[i]=0;r="settle";}break;
case "drop":if(s.wire[i]){t.wire[i]=0;r="drop";}break;
case "dropAck":if(s.ack[i]){t.ack[i]=0;r="dropAck";}break;
case "crash":if(s.active){t.active=false;if(m==="lose_pending")t.out=t.out.map(x=>x===1?0:x);r="crash";}break;
case "recover":if(!s.active&&s.epoch<2){t.active=true;t.epoch++;r="recover";}break;
case "inspect":r="inspect";break;
}return {t,r};}
function check(s,a,t,r){
if(t.effects!==t.inbox[0]+t.inbox[1])return "receiver effect conservation";
for(let i=0;i<2;i++){
if(s.log[i]&&t.log[i]!==s.log[i])return "immutable sender message";
if(s.inbox[i]&&t.inbox[i]!==s.inbox[i])return "immutable receiver receipt";
if(Boolean(t.log[i])!==Boolean(t.out[i]))return "atomic outbox publication";
if(t.inbox[i]&&t.inbox[i]!==t.log[i])return "payload identity";
if(t.out[i]===2&&t.inbox[i]!==t.log[i])return "settled without receiver commit";
if(s.out[i]===2&&t.out[i]!==2)return "settlement monotonicity";
if(t.out[i]===2&&s.out[i]!==2&&!(r==="settle"&&a.i===i&&a.e===s.epoch&&s.active&&s.ack[i]===a.e*10+a.p))return "settlement authority";
}
if(t.epoch!==s.epoch&&!(r==="recover"&&!s.active&&t.active&&t.epoch===s.epoch+1))return "epoch";
if(["deny","inspect","replay"].includes(r)&&JSON.stringify(s)!==JSON.stringify(t))return "inert outcome";
return null;}
function explore(m){const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0;const counts={append:0,send:0,apply:0,dedup:0,settle:0,recover:0,late_receive:0,stale_denial:0,retry_after_recover:0};
for(let j=0;j<q.length;j++){const {s,trace}=q[j];for(const a of actions){const {t,r}=step(s,a,m);edges++;const fail=check(s,a,t,r);if(fail)return {fail,trace:[...trace,a]};if(Object.hasOwn(counts,r))counts[r]++;if((r==="apply"||r==="dedup")&&a.e<s.epoch)counts.late_receive++;if(r==="deny"&&a.k==="settle"&&s.active&&a.e<s.epoch&&s.ack[a.i]===a.e*10+a.p&&s.out[a.i]===1&&s.log[a.i]===a.p)counts.stale_denial++;if(r==="send"&&s.epoch>1&&s.inbox[a.i])counts.retry_after_recover++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,trace:[...trace,a]});}}}return {states:seen.size,edges,counts};}
const baseline=explore("none");if(baseline.fail||Object.values(baseline.counts).some(n=>!n))throw Error(JSON.stringify(baseline));const mutants={};for(const m of ["missing_outbox","repeat_effect","stale_settle","no_receipt","lose_pending"]){mutants[m]=explore(m);if(!mutants[m].fail)throw Error("undetected "+m);}return {baseline,mutants};}
console.log(JSON.stringify(outbox(),null,2));
