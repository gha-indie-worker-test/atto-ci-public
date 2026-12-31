// Three tenant slots, cap two unjoined workers; abstract serialized transition model.
const verify = function verify(){
const actions=["admit","cancel","finish-ok","finish-error","join","close","retire"];
function explore(mut){
 let init={closed:false,slots:["idle","idle","idle"],cancel:[false,false,false],debt:[false,false,false]},nodes=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]),attempts=0,edges=0,deniedCapacity=0,joined=0;
 const charged=s=>s.slots.filter(x=>x==="running"||x.startsWith("finished")).length;
 for(let i=0;i<nodes.length;i++){let {s,trace}=nodes[i];for(let a of actions)for(let j=0;j<(a==="close"?1:3);j++){
 attempts++;let n=JSON.parse(JSON.stringify(s)),v=s.slots[j],ok=true;
 switch(a){
 case "admit":{let count=mut==="count-running-only"?s.slots.filter(x=>x==="running").length:mut==="cancel-releases-budget"?s.slots.filter((x,k)=>(x==="running"||x.startsWith("finished"))&&!s.cancel[k]).length:charged(s);
 if(s.closed||v!=="idle")ok=false;else if(count>=2){deniedCapacity++;ok=false;}else{n.slots[j]="running";n.debt[j]=true;n.cancel[j]=false;}break;}
 case "cancel":if(v!=="running"&&!v.startsWith("finished"))ok=false;else{n.cancel[j]=true;if(mut==="cancel-settles")n.debt[j]=false;}break;
 case "finish-ok":case "finish-error":if(v!=="running")ok=false;else{n.slots[j]=a==="finish-ok"?"finished-ok":"finished-error";if(mut==="finish-settles")n.debt[j]=false;}break;
 case "join":if(!v.startsWith("finished"))ok=false;else{n.slots[j]="idle";n.cancel[j]=false;n.debt[j]=false;joined++;}break;
 case "close":n.closed=true;break;
 case "retire":if(!s.closed||v!=="idle"||s.debt[j])ok=false;else n.slots[j]="retired";break;
 }
 if(!ok)continue;edges++;
 let violation=charged(n)>2?"capacity-overrun":n.slots.some((x,k)=>(x==="running"||x.startsWith("finished"))!==n.debt[k])?"physical-debt-mismatch":s.closed&&!n.closed?"reopen":null;
 if(violation)return {mut,violation,trace:[...trace,[a,j]]};
 let k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);nodes.push({s:n,trace:[...trace,[a,j]]})}
 }}
 return {mut,states:nodes.length,attempts,edges,deniedCapacity,joined};
}
let baseline=explore("none");if(baseline.violation||!baseline.deniedCapacity||!baseline.joined)throw Error("baseline");let controls=["count-running-only","cancel-releases-budget","cancel-settles","finish-settles"].map(m=>{let x=explore(m);if(!x.violation)throw Error("missed "+m);return x});return {baseline,controls};
};
console.log(JSON.stringify(verify()));
