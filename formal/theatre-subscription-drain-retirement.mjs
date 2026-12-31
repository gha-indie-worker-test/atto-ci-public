// MODEL ONLY: conservative drain-before-retirement policy for one logical subscription. No forced abandonment, handoff of pending effects, unbounded liveness, or production implementation.
function explore(n,bug="none"){
  // A single subscription generation; two or three fixed obligations.
  // Close admission first, then drain and fence old delivery, then retire.
  // No forced abandonment or automatic transfer to the successor.
  const full=(1<<n)-1,init=[0,0,0,0,0,0,0],q=[{s:init,p:-1,e:"initial"}],seen=new Set([init.join(",")]);let edges=0;const cover={};
  for(let j=0;j<q.length;j++){
    const [phase,pub,effects,ack,fence,newActive,offline]=q[j].s;
    const bad=(why,attempt)=>{const trace=[];for(let k=j;k>=0;k=q[k].p)trace.push(q[k].e);return {n,bug,why,attempt,trace:trace.reverse()}};
    const add=(e,c)=>{const t=q[j].s.slice();for(const [k,v] of c)t[k]=v;edges++;cover[e]=(cover[e]||0)+1;const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:j,e})}};
    if(ack&~effects)return bad("ack without effect");
    if(effects&~pub)return bad("effect not admitted");
    if(phase===2&&((ack&pub)!==pub||!fence))return bad("retirement before complete drain and fence");
    if(newActive&&phase!==2)return bad("successor before retirement");
    if(phase===0&&fence)return bad("fence while admission open");
    if(!offline){
      if(phase===0&&pub!==full)add("admit event",[[1,pub|((pub+1)&~pub)]]);
      if(phase===0)add("close admission",[[0,1]]);
      if(phase===1&&bug==="admit_after_close"&&pub!==full)return bad("admission after close","admit event");
      if(phase===1&&!fence&&((ack&pub)===pub||bug==="fence_early"))add("install durable fence",[[4,1]]);
      if(phase===1&&(fence&&(ack&pub)===pub||bug==="retire_early"))add("retire",[[0,2]]);
      if(!newActive&&(phase===2||bug==="activate_early"&&phase===1))add("activate successor",[[5,1]]);
      for(let i=0;i<n;i++){const b=1<<i;if(pub&b&&!(ack&b)&&(effects&b||bug==="ack_early"))add("persist ack",[[3,ack|b]]);}
    }
    if(fence&&(ack&pub)!==pub)return bad("fence before drain");
    for(let i=0;i<n;i++){
      const b=1<<i;if(!(pub&b))continue;
      if(fence){cover["reject delayed old delivery"]=(cover["reject delayed old delivery"]||0)+1;if(bug==="late_effect")return bad("accepted delivery after fence","deliver old");}
      else if(!(effects&b))add("apply effect",[[2,effects|b]]);
      else cover["dedup replay"]=(cover["dedup replay"]||0)+1;
    }
    add(offline?"recover coordinator":"crash coordinator",[[6,1-offline]]);
  }
  if(bug!=="none")throw Error("undetected "+bug);
  for(const e of ["admit event","close admission","apply effect","persist ack","install durable fence","retire","activate successor","reject delayed old delivery","dedup replay","crash coordinator","recover coordinator"])if(!cover[e])throw Error("vacuous "+e);
  return {n,states:q.length,edges};
}
console.log(JSON.stringify([2,3].flatMap(n=>['none','admit_after_close','fence_early','retire_early','activate_early','ack_early','late_effect'].map(b=>explore(n,b))),null,2));
