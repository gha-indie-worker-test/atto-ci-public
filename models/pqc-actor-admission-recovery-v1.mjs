// Bounded host-only recovery model: one crash and recovery, two requests, one epoch rotation.
// Atomic durable admission and epoch update assumed. In-flight acknowledgement is lost on crash.
// Admission consumes a replay identity even if delivery/ack is lost. No exactly-once delivery,
// persistence implementation, cryptographic protocol, filesystem or concurrency refinement claim.
function explore(){
  const mutations=["volatile-replay","defer-durable-until-ack","clear-on-restart","non-atomic-epoch","reopen-without-recovery"];
  const events=["admit0","admit1","ack0","ack1","crash","recover","rotate"];
  const schedules=[];
  function perm(pre,rest){if(!rest.length){schedules.push(pre);return;}for(const ev of rest){if(ev==="recover"&&!pre.includes("crash"))continue;if(ev.startsWith("ack")&&!pre.includes("admit"+ev.at(-1)))continue;perm([...pre,ev],rest.filter(x=>x!==ev));}}
  perm([],events);
  let cases=0,transitions=0,admissions=0,acks=0,rejections=0;
  const kills=Object.fromEntries(mutations.map(x=>[x,0]));
  for(const sched of schedules)for(const duplicate of [false,true])for(const secondEpoch of [0,1]){
    const tickets=[{id:0,epoch:0},{id:duplicate?0:1,epoch:secondEpoch}];
    const key=t=>`${t.epoch}:${t.id}`;
    function oracle(){
      let online=true,epoch=0;const durable=new Set(),pending=new Set(),out=[];
      for(const ev of sched){
        if(ev==="crash"){online=false;pending.clear();out.push("down");}
        else if(ev==="recover"){online=true;out.push("up");}
        else if(ev==="rotate"){if(online){epoch++;out.push("rotated");}else out.push("deny");}
        else {const i=Number(ev.at(-1)),t=tickets[i];if(ev.startsWith("admit")){if(online&&t.epoch===epoch&&!durable.has(key(t))){durable.add(key(t));pending.add(i);out.push("admit");}else out.push("deny");}
        else if(online&&pending.has(i)){pending.delete(i);out.push("ack");}else out.push("deny");}
      }return out;
    }
    function impl(m){
      let down=false,epoch=0,diskEpoch=0;const disk=new Set(),ram=new Set(),pending=[false,false],out=[];
      for(const ev of sched){
        if(ev==="crash"){down=m!=="reopen-without-recovery";ram.clear();pending.fill(false);out.push("down");continue;}
        if(ev==="recover"){down=false;epoch=diskEpoch;if(m==="clear-on-restart")disk.clear();out.push("up");continue;}
        if(ev==="rotate"){if(down){out.push("deny");continue;}epoch++;if(m!=="non-atomic-epoch")diskEpoch=epoch;out.push("rotated");continue;}
        const i=Number(ev.at(-1)),t=tickets[i],k=key(t);
        if(ev.startsWith("admit")){
          if(down||t.epoch!==epoch||disk.has(k)||ram.has(k)){out.push("deny");continue;}
          if(m==="volatile-replay"||m==="defer-durable-until-ack")ram.add(k);else disk.add(k);
          pending[i]=true;out.push("admit");
        }else{
          if(down||!pending[i]){out.push("deny");continue;}
          pending[i]=false;if(m==="defer-durable-until-ack"){disk.add(k);ram.delete(k);}out.push("ack");
        }
      }return out;
    }
    const expected=oracle(),actual=impl(null);if(expected.join()!==actual.join())throw Error("mismatch");
    for(const m of mutations)if(impl(m).join()!==expected.join())kills[m]++;
    cases++;transitions+=actual.length;admissions+=actual.filter(x=>x==="admit").length;acks+=actual.filter(x=>x==="ack").length;rejections+=actual.filter(x=>x==="deny").length;
  }
  if(schedules.length!==630||cases!==2520||transitions!==17640||Object.values(kills).some(x=>!x))throw Error("coverage");
  return {schedules:schedules.length,cases,transitions,admissions,acks,rejections,kills};
}
console.log(JSON.stringify(explore()));
