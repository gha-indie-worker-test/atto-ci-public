// Abstract RPC reusable slot, caller identity and bounded generation fencing.
// Host model only; no claims about real capabilities, network, crash durability or guest code.
function checkFence(m="none"){
 // Two caller identities, one reusable slot, three epochs (bounded, no wrap).
 const initial={epoch:0,owner:-1,phase:0,calls:0,replies:0,issued:0};
 const acts=["allocate","receive","forward","finish","settle","release","restart","reject"];
 const queue=[initial],seen=new Set([JSON.stringify(initial)]);let edges=0,witness=false;
 function transition(s,a,c,e){
   const t={...s};const bound=c===s.owner&&e===s.epoch;
   const valid=(m==="ignore_caller"||c===s.owner)&&(m==="ignore_epoch"||e===s.epoch);
   switch(a){
    case "allocate":if(s.phase===0&&s.epoch<2){t.owner=c;t.phase=1;t.calls=0;t.replies=0;t.issued++;}break;
    case "receive":if(s.phase===1&&valid)t.phase=2;break;
    case "forward":if(valid&&(s.phase===2||(m==="duplicate_forward"&&s.phase===3))){t.phase=3;t.calls++;}break;
    case "finish":if(s.phase===3&&valid)t.phase=4;break;
    case "settle":if(valid&&(s.phase===4||(m==="duplicate_settlement"&&s.phase===5))){t.phase=5;t.replies++;}break;
    case "reject":if(s.phase===2&&valid)t.phase=6;break;
    case "release":if((s.phase===5||s.phase===6)&&valid){t.phase=0;t.owner=-1;t.epoch=s.epoch+1;}break;
    case "restart":if(s.phase!==0&&s.epoch<2){t.phase=0;t.owner=-1;t.epoch=s.epoch+1;}else if(m==="wrap_epoch"&&s.epoch===2)t.epoch=0;break;
   }return t
 }
 function inv(s,t,a,c,e){
   const changed=JSON.stringify(s)!==JSON.stringify(t);
   if(["receive","forward","finish","settle","reject","release"].includes(a)&&changed&&(c!==s.owner||e!==s.epoch))return "request/epoch identity mismatch";
   if(t.epoch<s.epoch||t.epoch>2)return "epoch wrapped";
   if(t.calls>1||t.replies>1||t.replies>t.calls)return "nonlinear authority";
   if(a==="allocate"&&changed&&(s.phase!==0||s.epoch>=2))return "allocation while occupied or exhausted";
   if(a==="forward"&&changed&&s.phase!==2)return "forward outside receive";
   if(a==="settle"&&changed&&s.phase!==4)return "settlement without completed dispatch";
   return null
 }
 for(let i=0;i<queue.length;i++){const s=queue[i];if(s.epoch===1&&s.phase===5&&s.issued===2)witness=true;
   for(const a of acts)for(let c=0;c<2;c++)for(let e=0;e<=2;e++){const t=transition(s,a,c,e);edges++;const reason=inv(s,t,a,c,e);if(reason)return {reason,states:seen.size,edges,action:{a,c,e}};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t)}}
 }
 return {reason:null,states:seen.size,edges,witness}
}
const baseline=checkFence();
if(baseline.reason||!baseline.witness)throw Error(JSON.stringify(baseline));
const mutations={};
for(const m of ['ignore_caller','ignore_epoch','duplicate_forward','duplicate_settlement','wrap_epoch']){const v=checkFence(m);if(!v.reason)throw Error('undetected '+m);mutations[m]=v;}
console.log(JSON.stringify({baseline,mutations},null,2));
