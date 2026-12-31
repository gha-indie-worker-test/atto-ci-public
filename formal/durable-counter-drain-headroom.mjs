// Abstract counter headroom, not production workflow implementation. cap=8, two recovery credits.
function verify(mode) {
  const cap=8,initial={v:1,p:0,u:0,r:2,closed:false};
  const q=[{s:initial,trace:[]}], seen=new Set([JSON.stringify(initial)]);let edges=0,violation=null;
  const witness={admit:false,claim:false,settle:false,recover:false,close:false,deny:false};
  const need=s=>2*s.p+s.u+s.r+1;
  for(let i=0;i<q.length;i++){
    const {s,trace}=q[i];
    if(s.v>cap||s.v<0||s.p<0||s.u<0||s.r<0||(!s.closed&&s.v+need(s)>cap)||s.closed&&(s.p+s.u!==0)){
      violation={trace,state:s};break;
    }
    function step(label,change){
      edges++;const n={...s,...change},k=JSON.stringify(n);
      if(!seen.has(k)){seen.add(k);q.push({s:n,trace:[...trace,label]});}
    }
    if(s.closed)continue;
    if(s.v+need(s)+3<=cap||(mode==="admission"&&s.v<cap)){witness.admit=true;step("admit",{v:s.v+1,p:s.p+1});}else witness.deny=true;
    if(s.p>0){witness.claim=true;step("claim",{v:s.v+1,p:s.p-1,u:s.u+1});step("cancel prepared",{v:s.v+1,p:s.p-1});}
    if(s.u>0){witness.settle=true;step("settle",{v:s.v+1,u:s.u-1});}
    if(s.r>0){witness.recover=true;step("recover",{v:s.v+1,r:s.r-1});}
    else if(mode==="unbudgeted_recovery"&&s.v<cap)step("unbudgeted recover",{v:s.v+1});
    if(s.p+s.u===0){witness.close=true;step("close",{v:s.v+1,closed:true});}
  }
  return {mode,states:seen.size,edges,witness,violation};
}
const results=['safe','admission','unbudgeted_recovery'].map(verify);
if(results[0].violation||!Object.values(results[0].witness).every(Boolean)||results.slice(1).some(x=>!x.violation))throw Error(JSON.stringify(results));
for(const result of results)console.log(JSON.stringify(result));
console.log('COUNTER_DRAIN_MODEL_PASS');
