// Abstract one-slot broker: reservation, spawn, physical terminal result, join, close. No OS or memory-model refinement.
const verify = function verify(){
 const acts=["start","spawn-failed","spawn-ok","worker-ok","worker-error","join","close","retire","poll"];
 const init={closed:false,live:true,debt:false,worker:"none",result:"none"};
 function next(s,a,m){if(!s.live)return null;let n={...s};switch(a){
 case "start":if(s.closed||s.worker!=="none"||s.debt)return null;n.debt=true;n.worker="reserved";return n;
 case "spawn-failed":if(s.worker!=="reserved")return null;n.worker="none";n.debt=false;return n;
 case "spawn-ok":if(s.worker!=="reserved")return null;n.worker="running";if(m==="detach-on-submit")n.debt=false;return n;
 case "worker-ok":case "worker-error":if(s.worker!=="running")return null;n.worker=a==="worker-ok"?"finished-ok":"finished-error";if(m==="ack-on-finish")n.debt=false;return n;
 case "join":if(!s.worker.startsWith("finished"))return null;n.result=s.worker.endsWith("ok")?"ok":"error";n.worker="none";if(m!=="leak-error-debt"||n.result==="ok")n.debt=false;return n;
 case "close":n.closed=true;if(m==="cancel-is-complete"){n.debt=false;n.worker="none"}return n;
 case "retire":if(!s.closed||s.debt||s.worker!=="none")return null;n.live=false;return n;
 case "poll":return n;
 }}
 function explore(m){let nodes=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]),attempts=0,edges=0,joinedOk=0,joinedError=0,retired=0;for(let i=0;i<nodes.length;i++){let {s,trace}=nodes[i];for(let a of acts){attempts++;let n=next(s,a,m);if(!n)continue;edges++;let err=(n.worker!=="none")!==n.debt?"worker-debt-mismatch":(!n.live&&(n.debt||n.worker!=="none"))?"premature-retirement":(a==="close"||a==="poll")&&(s.debt!==n.debt||s.worker!==n.worker)?"invented-settlement":a==="join"&&n.debt?"joined-debt-leaked":null;if(err)return {mut:m,violation:err,trace:[...trace,a]};if(a==="join"){if(n.result==="ok")joinedOk++;else joinedError++}if(a==="retire")retired++;let k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);nodes.push({s:n,trace:[...trace,a]})}}}return {mut:m,states:nodes.length,attempts,edges,joinedOk,joinedError,retired}}
 const baseline=explore("none");if(baseline.violation||!baseline.joinedOk||!baseline.joinedError||!baseline.retired)throw Error("coverage");const controls=["detach-on-submit","ack-on-finish","cancel-is-complete","leak-error-debt"].map(m=>{const x=explore(m);if(!x.violation)throw Error("missed "+m);return x});return {baseline,controls};
};
console.log(JSON.stringify(verify()));
