// Finite identity-and-clock reference, not production scheduler.
// Persistent target, atomic ticks and enforced successful dispatch gap.
function verifyDispatchClock(){
  const ids=[0,1,2,3,4];
  let profiles=0,states=0,edges=0,services=0,checks=0;
  const defects={budgetReset:0,frontRequeue:0,headBypass:0,lateTick:0,frontAdmission:0};
  for(let cap=1;cap<=4;cap++)for(let gap=1;gap<=5;gap++){
    profiles++;
    const lists=[];
    function enumerate(q){
      if(q.includes(0))lists.push(q);
      if(q.length<cap)for(const id of ids)if(!q.includes(id))enumerate([...q,id]);
    }
    enumerate([]);
    const rank=(q,b)=>q.indexOf(0)*gap+b;
    const memo=new Map();
    function transitions(q,b){
      const result=[];
      if(q[0]===0)result.push({kind:"service",q:null,b:0});
      else{
        result.push({kind:"dispatch",q:q.slice(1),b:gap});
        result.push({kind:"requeue",q:[...q.slice(1),q[0]],b:gap});
      }
      if(b>1){
        result.push({kind:"tick",q,b:b-1});
        for(const id of q)if(id!==0)result.push({kind:"remove",q:q.filter(x=>x!==id),b:b-1});
        if(q.length<cap)for(const id of ids)if(!q.includes(id))result.push({kind:"append",q:[...q,id],b:b-1});
      }
      return result;
    }
    function distance(q,b){
      const k=q.join(",")+"|"+b;
      if(memo.has(k))return memo.get(k);
      let worst=0;
      for(const e of transitions(q,b)){
        if(e.q===null){worst=Math.max(worst,1);continue;}
        if(rank(e.q,e.b)>=rank(q,b))throw Error("nondecreasing edge");
        worst=Math.max(worst,1+distance(e.q,e.b));
      }
      memo.set(k,worst);
      return worst;
    }
    function legal(q,b,e){
      if(e.q===null)return e.kind==="service"&&q[0]===0&&e.b===0;
      return e.q.includes(0)&&new Set(e.q).size===e.q.length&&e.q.length<=cap&&e.b>=1&&e.b<=gap&&rank(e.q,e.b)<rank(q,b)
        &&(!(e.kind==="dispatch"||e.kind==="requeue")||q[0]!==0);
    }
    for(const q of lists)for(let b=1;b<=gap;b++){
      states++;
      const r=rank(q,b);
      if(r>cap*gap||r<1||distance(q,b)!==r)throw Error("exact worst-case mismatch");
      checks++;
      for(const e of transitions(q,b)){
        edges++;
        if(!legal(q,b,e))throw Error("invalid transition");
        if(e.q===null)services++;
      }
      if(b>1&&!legal(q,b,{kind:"tick",q,b:gap}))defects.budgetReset++;
      if(q[0]!==0&&!legal(q,b,{kind:"requeue",q,b:gap}))defects.frontRequeue++;
      if(q[0]===0&&q.length>1&&!legal(q,b,{kind:"dispatch",q:q.filter((_,i)=>i!==1),b:gap}))defects.headBypass++;
      if(b===1&&!legal(q,b,{kind:"tick",q,b:0}))defects.lateTick++;
      if(b>1&&q.length<cap){
        const id=ids.find(x=>!q.includes(x));
        if(!legal(q,b,{kind:"append",q:[id,...q],b:b-1}))defects.frontAdmission++;
      }
    }
    if(memo.size!==lists.length*gap)throw Error("state census mismatch");
  }
  if(profiles!==20||states!==2940||edges!==12760||services!==960||checks!==2940||!Object.values(defects).every(x=>x>0))throw Error("missing coverage");
  return {profiles,states,edges,services,checks,defects};
}
console.log('READY_LIST_CLOCK_PASS',JSON.stringify(verifyDispatchClock()));
