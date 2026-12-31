// Bounded host reference: two devices, unequal in-flight message-count windows, three log positions, two epochs. No byte-memory, liveness, or compiler proof.
function checkWindows(){
const W=[1,2],MAX=3;
const initial={tail:0,devices:[{epoch:0,on:false,ack:0,offer:0},{epoch:0,on:false,ack:0,offer:0}]};
const actions=[{k:"append"},{k:"crash"},{k:"inspect"}];
for(let d=0;d<2;d++){actions.push({k:"connect",d},{k:"disconnect",d});for(let e=1;e<=2;e++){actions.push({k:"offer",d,e});for(let n=1;n<=MAX;n++)actions.push({k:"ack",d,e,n});}}
function step(s,a,m){const t={tail:s.tail,devices:s.devices.map(x=>({...x}))};const {k,d,e,n}=a;const p=s.devices[d],q=t.devices[d];let r="deny";
switch(k){
case "append":if(s.tail<MAX){t.tail++;r="append";}break;
case "connect":if(!p.on&&p.epoch<2){q.on=true;q.epoch++;q.offer=q.ack;r="connect";}break;
case "disconnect":if(p.on){q.on=false;if(m!=="retain_credit")q.offer=q.ack;r="disconnect";}break;
case "crash":for(const x of t.devices){x.on=false;x.offer=x.ack;}r="crash";break;
case "offer":if(p.on&&p.epoch===e&&p.offer<s.tail){if((p.offer-p.ack>=W[d]&&m!=="ignore_capacity")||(m==="couple_devices"&&s.devices[1-d].offer-s.devices[1-d].ack===W[1-d]))r="full";else{q.offer++;r="offer";}}break;
case "ack":if(p.on&&(p.epoch===e||m==="stale_ack")&&n<=p.offer){if(n<=p.ack)r="repeat";else if(n===p.ack+1){q.ack=n;if(m==="cross_credit")t.devices[1-d].offer=t.devices[1-d].ack;r="ack";}}break;
case "inspect":r="inspect";break;
}return {t,r};}
function invariant(s,a,t,r){
if(t.tail!==s.tail+(r==="append"?1:0)||t.tail>MAX)return "durable tail";
for(let i=0;i<2;i++){const p=s.devices[i],q=t.devices[i];if(q.ack<p.ack||q.ack>q.offer||q.offer>t.tail||q.offer-q.ack>W[i]||(!q.on&&q.offer!==q.ack))return "window conservation";
if(i!==a.d&&a.k!=="crash"&&JSON.stringify(p)!==JSON.stringify(q))return "device isolation";
if(q.epoch!==p.epoch&&!(r==="connect"&&i===a.d&&q.epoch===p.epoch+1))return "epoch";
if(q.ack!==p.ack&&!(r==="ack"&&i===a.d&&p.on&&a.e===p.epoch&&q.ack===p.ack+1&&q.ack<=p.offer))return "ack fence";
}
if(a.k==="offer"){const p=s.devices[a.d];const expected=!p.on||a.e!==p.epoch||p.offer===s.tail?"deny":p.offer-p.ack===W[a.d]?"full":"offer";if(r!==expected)return "local admission availability";if(r==="offer"&&t.devices[a.d].offer!==p.offer+1)return "offer order";}
if(r==="repeat"&&a.e!==s.devices[a.d].epoch)return "repeat fence";
if(["deny","full","repeat","inspect"].includes(r)&&JSON.stringify(s)!==JSON.stringify(t))return "inert denial";
return null;}
function explore(m){const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0;const counts={offer:0,full:0,ack:0,repeat:0,independent_offer:0,reconnect:0,crash_with_credit:0};
for(let i=0;i<q.length;i++){const {s,trace}=q[i];for(const a of actions){const {t,r}=step(s,a,m);edges++;const bad=invariant(s,a,t,r);if(bad)return {bad,trace:[...trace,a]};if(Object.hasOwn(counts,r))counts[r]++;if(r==="offer"&&s.devices[1-a.d].offer-s.devices[1-a.d].ack===W[1-a.d])counts.independent_offer++;if(r==="connect"&&t.devices[a.d].epoch===2)counts.reconnect++;if(r==="crash"&&s.devices.some(x=>x.offer>x.ack))counts.crash_with_credit++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,trace:[...trace,a]});}}}return {states:seen.size,edges,counts};}
const baseline=explore("none");if(baseline.bad||Object.values(baseline.counts).some(x=>!x))throw Error(JSON.stringify(baseline));const mutants={};for(const m of ["ignore_capacity","couple_devices","retain_credit","stale_ack","cross_credit"]){mutants[m]=explore(m);if(!mutants[m].bad)throw Error("undetected "+m);}return {baseline,mutants};}
console.log(JSON.stringify(checkWindows(),null,2));
