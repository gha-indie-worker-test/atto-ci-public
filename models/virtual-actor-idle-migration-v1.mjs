// Finite host abstraction, not guest, storage, consensus or liveness proof.
// One logical identity, two placements, three generations, one queued and one live turn, one pin, bounded revision. Atomic directory transitions assumed.
// Run: node models/virtual-actor-idle-migration-v1.mjs
function model(){
const initial={phase:"active",g:1,host:0,next:0,pending:0,live:0,pin:0,rev:0,restored:-1};
const actions=["admit","start","commit","finish","pin","unpin","idle","move","retire","reserve","restore","publish","abort","stale_commit","inspect"];
function step(s,a,m){let t={...s};switch(a){
case "admit":if((s.phase==="active"||m==="admit_fenced"&&s.phase==="fenced")&&!s.pending)t.pending=1;break;
case "start":if(s.phase==="active"&&s.pending&&!s.live){t.pending=0;t.live=1;}break;
case "commit":if(s.phase==="active"&&s.live&&s.rev<2)t.rev++;break;
case "finish":if(s.phase==="active"&&s.live)t.live=0;break;
case "pin":if(s.phase==="active"&&s.live)t.pin=1;break;
case "unpin":if(s.pin)t.pin=0;break;
case "idle":case "move":if(s.phase==="active"&&(!s.live||m==="ignore_live")&&(!s.pending||m==="ignore_queue")&&(!s.pin||m==="ignore_pin")){t.phase="fenced";t.next=a==="move"?1-s.host:s.host;}break;
case "retire":if(s.phase==="fenced"&&!s.live&&!s.pending&&!s.pin){t.phase="dormant";t.restored=-1;}break;
case "reserve":if(s.phase==="dormant"&&s.g<3){t.g++;t.phase="initializing";t.host=s.next;t.restored=-1;}break;
case "restore":if(s.phase==="initializing")t.restored=s.rev;break;
case "publish":if(s.phase==="initializing"&&(s.restored===s.rev||m==="skip_restore"))t.phase="active";break;
case "abort":if(s.phase==="initializing"){t.phase="dormant";t.restored=-1;}break;
case "stale_commit":if(m==="stale_write"&&s.g>1&&s.rev<2)t.rev++;break;
}return t}
function check(s,a,t){
if(s.phase==="active"&&t.phase==="fenced"&&(s.live||s.pin||s.pending))return "non-idle fence";
if(s.phase!=="active"&&t.pending>s.pending)return "admission after fence";
if(s.phase==="initializing"&&t.phase==="active"&&s.restored!==s.rev)return "publish before restore";
if(t.rev!==s.rev&&(a!=="commit"||s.phase!=="active"||!s.live))return "unauthorized commit";
if(t.g<s.g||t.g>s.g+1||(t.g!==s.g&&!(s.phase==="dormant"&&t.phase==="initializing")))return "generation violation";
if(a==="inspect"&&JSON.stringify(s)!==JSON.stringify(t))return "inspection side effect";
if(s.host!==t.host&&!(s.phase==="dormant"&&t.phase==="initializing"))return "placement changed before retirement";
return null;}
function explore(mutant){const q=[{s:initial,path:[]}],seen=new Set([JSON.stringify(initial)]);let n=0,moves=0,publishes=0;for(let i=0;i<q.length;i++){let {s,path}=q[i];for(let a of actions){let t=step(s,a,mutant);n++;let fail=check(s,a,t);if(fail)return {fail,path:[...path,a]};if(a==="move"&&t.phase!==s.phase)moves++;if(a==="publish"&&t.phase!==s.phase)publishes++;let k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,path:[...path,a]})}}}return {states:seen.size,transitions:n,moves,publishes};}
const baseline=explore("none");if(baseline.fail||!baseline.moves||!baseline.publishes)throw Error("baseline failed or vacuous "+JSON.stringify(baseline));const mutants={};for(let m of ["ignore_live","ignore_queue","ignore_pin","admit_fenced","skip_restore","stale_write"]){mutants[m]=explore(m);if(!mutants[m].fail)throw Error("undetected mutant "+m)}return {baseline,mutants};
}
console.log(JSON.stringify(model(),null,2));
