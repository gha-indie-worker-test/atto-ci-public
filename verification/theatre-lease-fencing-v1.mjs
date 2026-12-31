// Bounded lease reference: trusted atomic authority/resource gate; not Raft, real clock, storage or transport proof.
function checkLease(mutant="none"){
  // Time is a trusted committed logical tick; bounds are deliberately tiny.
  // [time, ownerIncarnation, deadline, issuedFence, resourceFence, phase, currentA, quorum]
  // phase: 0 ordinary, 1 prepared, 2 commit decided, 3 abort decided.
  const start=[0,0,0,0,0,0,1,1], queue=[{s:start,parent:-1,label:"start"}],seen=new Set([start.join(",")]);
  let edges=0,accepted=0,expiredPrepared=0,renewals=0,recoveries=0,stale=0,partition=0,grants=0;
  for(let k=0;k<queue.length;k++){
    const {s}=queue[k],[t,owner,deadline,fence,resource,phase,inc,quorum]=s;
    const witness=(why,label)=>{let trace=[label];for(let j=k;j>0;j=queue[j].parent)trace.push(queue[j].label);return {mutant,why,trace:trace.reverse()}};
    const add=(changes,label)=>{let v=s.slice();for(const [i,x] of changes)v[i]=x;edges++;let key=v.join(",");if(!seen.has(key)){seen.add(key);queue.push({s:v,parent:k,label})}};
    const current=x=>x===inc||x===3;
    const live=owner!==0&&t<deadline&&current(owner);
    if(phase===1&&t>=deadline)expiredPrepared++;
    if(t<4&&quorum)add([[0,t+1]],"commit clock tick");
    add([[7,1-quorum]],quorum?"lose quorum":"restore quorum");
    if(inc===1)add([[6,2]],"restart actor A");
    if(owner&&quorum&&(!phase||phase===3)&&(!live||phase===3))add([[1,0],[2,0],[5,0]],"clear expired/aborted");
    if(owner&&quorum&&phase===2){recoveries++;add([[1,0],[2,0],[5,0]],"recover committed effect and release")}
    if(owner&&phase===1&&quorum){add([[5,2]],"decide commit");add([[5,3]],"decide abort")}
    if(owner&&phase===1&&t>=deadline&&mutant==="timeout_prepared")return witness("prepared reservation removed without authoritative decision","timeout release");
    if(!owner&&fence<3&&(quorum||mutant==="minority_grant")){
      if(!quorum)return witness("grant without quorum","minority grant");
      for(const x of [inc,3]){
        grants++;
        add([[1,x],[2,t+2],[3,fence+1],[4,fence+1]],"commit grant "+x);
      }
    }
    if(live&&quorum&&phase===0){
      if(deadline<t+2){renewals++;add([[2,t+2]],"renew current lease")}
      add([[5,1]],"durable prepare");
      add([[1,0],[2,0]],"release");
    }
    for(const x of [1,2,3])for(let f=0;f<=3;f++){
      const authorized=quorum&&live&&phase===0&&x===owner&&f===fence&&f===resource;
      const candidate=(quorum||mutant==="partition_write")&&owner!==0&&phase===0&&
        (t<deadline||mutant==="expired_write")&&(current(owner)||mutant==="old_incarnation")&&
        (x===owner||mutant==="wrong_owner")&&((f===fence&&f===resource)||mutant==="stale_fence");
      if(!authorized){stale++;if(!quorum)partition++}
      if(candidate&&!authorized)return witness("unauthorized resource mutation",`write owner=${x} fence=${f}`);
      if(candidate)accepted++;
    }
  }
  if(mutant!=="none")throw Error("undetected "+mutant);
  if(!accepted||!expiredPrepared||!renewals||!recoveries||!stale||!partition||!grants)throw Error("vacuous lease coverage");
  return {mutant,states:seen.size,edges,accepted,expiredPrepared,renewals,recoveries,stale,partition,grants};
}
function checkQuorum(n,minimum=Math.floor(n/2)+1){
  const sets=[];for(let x=0;x<1<<n;x++)if(x.toString(2).replace(/0/g,"").length>=minimum)sets.push(x);
  let pairs=0;for(const a of sets)for(const b of sets){pairs++;if(!(a&b))return {n,minimum,why:"disjoint certificates",a,b}}
  return {n,minimum,sets:sets.length,pairs};
}
function run(){
 const mutations=["timeout_prepared","minority_grant","partition_write","expired_write","old_incarnation","wrong_owner","stale_fence"];
 const results=[checkLease(),...mutations.map(checkLease),checkQuorum(3),checkQuorum(5),checkQuorum(5,2)];
 if(results.slice(1,8).some(x=>!x.why)||results[8].why||results[9].why||!results[10].why)throw Error("negative controls failed");
 return results;
}
console.log(JSON.stringify(run(),null,2));
