// Two already-admitted unary deliveries, abstract receive/forward/reply lifecycle.
// No transport, scheduler refinement, cancellation rollback, or liveness claim.
function exploreMiddleware(mutant="none"){
  // phase: 0 waiting, 1 in receive, 2 dispatched, 3 returned, 4 replied, 5 rejected, 6 timed out before dispatch, 7 timed out after dispatch.
  const start=[{p:0,calls:0,replies:0},{p:0,calls:0,replies:0}];
  const verbs=["receive","forward","wrong_context","direct","reject","return","reply","timeout","fallthrough"];
  const queue=[start],seen=new Set([JSON.stringify(start)]);let edges=0;
  function step(s,i,v){const t=s.map(x=>({...x})),x=t[i];switch(v){
    case "receive":if(x.p===0)x.p=1;break;
    case "forward":if(x.p===1||(mutant==="duplicate_forward"&&x.p===2)){x.p=2;x.calls++;}break;
    case "wrong_context":if(mutant==="wrong_context"&&x.p===1){x.p=2;x.calls++;}break;
    case "direct":if(mutant==="direct"&&x.p===0){x.p=2;x.calls++;}break;
    case "reject":if(x.p===1)x.p=5;break;
    case "fallthrough":if(x.p===1){if(mutant==="implicit_forward"){x.p=2;x.calls++;}else x.p=5;}break;
    case "return":if(x.p===2)x.p=3;break;
    case "reply":if(x.p===3||(mutant==="duplicate_reply"&&x.p===4)||(mutant==="late_reply"&&x.p===7)){x.p=4;x.replies++;}break;
    case "timeout":if(x.p===0||x.p===1)x.p=6;else if(x.p===2||x.p===3)x.p=7;break;
  }return t}
  function invariant(s,t,i,v){const a=s[i],b=t[i];if(b.calls!==a.calls&&!(v==="forward"&&a.p===1&&b.calls===a.calls+1))return "dispatch without unique current receive";if(b.replies!==a.replies&&!(v==="reply"&&a.p===3&&b.replies===a.replies+1))return "invalid settlement";if(b.calls>1||b.replies>1||b.replies>b.calls)return "cardinality";if([5,6,7].includes(a.p)&&JSON.stringify(a)!==JSON.stringify(b))return "terminal changed";if(JSON.stringify(s[1-i])!==JSON.stringify(t[1-i]))return "cross request state";return null}
  let witness=false;
  for(let k=0;k<queue.length;k++){const s=queue[k];if(s.every(x=>x.p===4))witness=true;for(let i=0;i<2;i++)for(const v of verbs){const t=step(s,i,v);edges++;const reason=invariant(s,t,i,v);if(reason)return {reason,states:seen.size,edges,action:[i,v]};const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push(t)}}}
  return {reason:null,states:seen.size,edges,witness};
}
const baseline=exploreMiddleware();
if(baseline.reason||!baseline.witness)throw Error(JSON.stringify(baseline));
const mutations={};
for(const m of ['duplicate_forward','wrong_context','direct','implicit_forward','duplicate_reply','late_reply']){const r=exploreMiddleware(m);if(!r.reason)throw Error('undetected '+m);mutations[m]=r;}
console.log(JSON.stringify({baseline,mutations},null,2));
