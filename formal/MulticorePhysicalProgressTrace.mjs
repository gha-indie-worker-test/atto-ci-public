// Candidate strict FIFO trace qualification for synthetic bounded CPU-saturation scenarios.
// Not a runtime implementation, authentication mechanism, or wall-clock proof.
function verifyTrace(profile, events) {
  const {workers, quantum, tasks} = profile;
  const fail = m => {throw Error(m);};
  const check = (c,m) => {if(!c)fail(m);};
  const nat = n => Number.isSafeInteger(n)&&n>=0;
  check(nat(workers)&&workers>=2&&workers<=32&&nat(quantum)&&quantum>0&&quantum<=1000000,"profile");
  check(Array.isArray(tasks)&&tasks.length>workers&&tasks.length<=128&&new Set(tasks).size===tasks.length&&tasks.every(x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(x)),"tasks");
  check(Array.isArray(events)&&events.length<=65536,"events");
  const ready=tasks.slice(), active=Array(workers).fill(null), done=new Set(), io=[], control=[];
  const ioIds=new Set(), controlIds=new Set(), firstWave=new Set();
  let saturatedIO=0,saturatedControl=0,peerAfterQuantum=0,quantumReleases=0;
  const busy=()=>active.every(x=>x!==null);
  const fields={dispatch:["worker","task"],reduce:["worker","task","count"],release:["worker","task","outcome"],io_submit:["id"],io_service:["id","domain"],control_submit:["id"],control_service:["id","domain"]};
  for(const [index,e] of events.entries()){
    check(e&&typeof e==="object"&&!Array.isArray(e)&&Object.hasOwn(fields,e.kind),"event kind");
    const expected=["kind",...fields[e.kind]].sort();
    check(Object.keys(e).sort().join(",")===expected.join(","),"event fields");
    if(["dispatch","reduce","release"].includes(e.kind)){
      check(nat(e.worker)&&e.worker<workers&&tasks.includes(e.task),"identity");
      const a=active[e.worker];
      if(e.kind==="dispatch"){
        check(a===null&&!active.some(x=>x?.task===e.task),"duplicate physical claim");
        check(ready[0]===e.task,"FIFO dispatch");
        ready.shift(); active[e.worker]={task:e.task,spent:0};
        if(quantumReleases===0)firstWave.add(e.task);
        else if(!firstWave.has(e.task))peerAfterQuantum++;
      }else{
        check(a!==null&&a.task===e.task,"physical claim mismatch");
        if(e.kind==="reduce"){
          check(nat(e.count)&&e.count>0&&e.count<=quantum-a.spent,"quantum exceeded");
          a.spent+=e.count;
        }else{
          check(e.outcome==="done"||e.outcome==="quantum","release outcome");
          if(e.outcome==="quantum"){
            check(a.spent===quantum,"premature quantum release");
            quantumReleases++;ready.push(e.task);
          }else done.add(e.task);
          active[e.worker]=null;
        }
      }
    }else{
      const isIO=e.kind.startsWith("io_"), queue=isIO?io:control, ids=isIO?ioIds:controlIds;
      check(typeof e.id==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(e.id),"service identity");
      if(e.kind.endsWith("_submit")){
        check(!ids.has(e.id)&&queue.length<128,"duplicate or full service queue");
        ids.add(e.id);queue.push(e.id);
      }else{
        check(e.domain===(isIO?"reactor":"control"),"wrong service domain");
        check(queue[0]===e.id,"service FIFO or missing request");
        queue.shift();
        if(busy()){if(isIO)saturatedIO++;else saturatedControl++;}
      }
    }
    const live=[...ready,...active.filter(Boolean).map(x=>x.task),...done];
    check(live.length===tasks.length&&new Set(live).size===tasks.length,"task conservation");
  }
  check(ready.length===0&&active.every(x=>x===null)&&done.size===tasks.length&&io.length===0&&control.length===0,"incomplete trace");
  check(saturatedIO>0&&saturatedControl>0&&peerAfterQuantum>0&&quantumReleases>0,"missing progress witnesses");
  return {events:events.length,completed:done.size,saturatedIO,saturatedControl,peerAfterQuantum,quantumReleases};
}
function selfTest(){
  const p={workers:2,quantum:3,tasks:["cpu0","cpu1","peer"]};
  const d=(worker,task)=>({kind:"dispatch",worker,task}),r=(worker,task,count)=>({kind:"reduce",worker,task,count}),x=(worker,task,outcome)=>({kind:"release",worker,task,outcome});
  const is={kind:"io_submit",id:"read"},iv={kind:"io_service",id:"read",domain:"reactor"},cs={kind:"control_submit",id:"stop"},cv={kind:"control_service",id:"stop",domain:"control"};
  const prefix=[d(0,"cpu0"),d(1,"cpu1"),r(0,"cpu0",1),r(1,"cpu1",3)];
  const suffix=[r(0,"cpu0",2),x(0,"cpu0","quantum"),d(0,"peer"),x(0,"peer","done"),d(0,"cpu0"),x(0,"cpu0","done"),x(1,"cpu1","done")];
  const permutations=a=>a.length===0?[[]]:a.flatMap((v,i)=>permutations(a.filter((_,j)=>i!==j)).map(t=>[v,...t]));
  let accepted=0,rejectedOrder=0;
  for(const order of permutations([is,iv,cs,cv])){
    const valid=order.indexOf(is)<order.indexOf(iv)&&order.indexOf(cs)<order.indexOf(cv);
    let passed=true;try{verifyTrace(p,[...prefix,...order,...suffix]);}catch(e){passed=false;}
    if(passed!==valid)throw Error("service interleaving mismatch");
    if(valid)accepted++;else rejectedOrder++;
  }
  const baseline=[...prefix,is,iv,cs,cv,...suffix], result=verifyTrace(p,baseline);
  const cases=[
    ["duplicate claim",a=>a[1]=d(1,"cpu0"),"duplicate physical claim"],
    ["non-FIFO dispatch",a=>a[0]=d(0,"peer"),"FIFO dispatch"],
    ["over-budget turn",a=>a[2]=r(0,"cpu0",4),"quantum exceeded"],
    ["release before boundary",a=>a[8]=r(0,"cpu0",1),"premature quantum release"],
    ["wrong worker release",a=>a[9]=x(1,"cpu0","quantum"),"physical claim mismatch"],
    ["coupled reactor",a=>a[5]={...iv,domain:"cpu"},"wrong service domain"],
    ["coupled control",a=>a[7]={...cv,domain:"cpu"},"wrong service domain"],
    ["service deferred until idle",a=>{const service=a.splice(5,1)[0];a.push(service);},"missing progress witnesses"],
    ["lost control",a=>a.splice(7,1),"incomplete trace"],
    ["lost physical release",a=>a.pop(),"incomplete trace"],
    ["missing peer witness",a=>{a.splice(0,a.length,d(0,"cpu0"),d(1,"cpu1"),is,iv,cs,cv,x(0,"cpu0","done"),d(0,"peer"),x(0,"peer","done"),x(1,"cpu1","done"));},"missing progress witnesses"],
    ["duplicate service ticket",a=>a.splice(5,0,is),"duplicate or full service queue"]
  ];
  for(const [name,mutate,expected] of cases){const a=baseline.slice();mutate(a);let reason;try{verifyTrace(p,a);}catch(e){reason=e.message;}if(reason!==expected)throw Error(name+": expected "+expected+", got "+reason);}
  return {result,acceptedInterleavings:accepted,rejectedInterleavings:rejectedOrder,negativeControls:cases.length};
}
console.log(JSON.stringify(selfTest()));
export {verifyTrace};
