// Abstract independent durable participants; assumes an authoritative durable decision oracle.
function check(n,mutant="none"){
  const full=(1<<n)-1;
  // durable prepare, coordinator evidence, local commit/abort, durable decision,
  // historical decision, applied receipts, published, offline mask
  const start=[0,0,0,0,0,0,0,0,0];
  const seen=new Set([start.join(",")]),q=[{s:start,parent:-1,label:"start"}];
  let edges=0,commit=false,abort=false,preparedOffline=false,lostAck=false,partialCommit=false;
  for(let k=0;k<q.length;k++){
    const {s}=q[k], [p,e,c,a,d,h,r,pub,off]=s;
    let bad=(e&~p)?"durable prepare disappeared after acknowledgement":
      (c&a)?"participant contradictory terminal outcomes":
      (d!==0&&d!==h||h!==0&&d===0)?"durable decision lost or changed":
      d===1&&e!==full?"commit without all durable prepares":
      c&&d!==1?"participant commit without authoritative decision":
      a&&d!==2?"participant abort without authoritative decision":
      (r&~c)?"applied receipt before durable commit":
      pub&&(d!==1||r!==full)?"publication before all durable effects":"";
    if(bad){
      let trace=[];for(let j=k;j>0;j=q[j].parent)trace.push(q[j].label);
      return {n,mutant,bad,trace:trace.reverse()};
    }
    commit ||= pub===1;abort ||= a===full;preparedOffline ||= Boolean(p&off);
    lostAck ||= Boolean(c&~r);partialCommit ||= c!==0&&c!==full;
    const add=(t,label)=>{edges++;let key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,parent:k,label})}};
    const set=(i,v,label)=>{let t=s.slice();t[i]=v;add(t,label)};
    const coordinator=1<<n;
    // At most one crashed process at a time; five participants still tractable.
    if(!off)for(let i=0;i<=n;i++){
      let t=s.slice();t[8]=1<<i;
      if(mutant==="forget_decision"&&i===n)t[4]=0;
      if(mutant==="forget_prepare"&&i<n&&!(c&(1<<i)))t[0]&=~(1<<i);
      add(t,"crash "+i);
    }else set(8,0,"restart");
    for(let i=0;i<n;i++){
      let b=1<<i;if(off&b)continue;
      if(d===0&&!(p&b))set(0,p|b,"prepare "+i);
      if((p&b)&&!(e&b)&&!(off&coordinator)&&d===0)set(1,e|b,"deliver prepare receipt "+i);
      if((p&b)&&!(c&b)&&!(a&b)&&(d===1||mutant==="untrusted_commit"))set(2,c|b,"apply commit "+i);
      if(!(a&b)&&!(c&b)&&(d===2||mutant==="timeout_abort"&&(p&b)))set(3,a|b,"apply abort "+i);
      if(!(r&b)&&!(off&coordinator)&&((c&b)||mutant==="early_receipt"&&(p&b)))set(6,r|b,"deliver applied receipt "+i);
    }
    if(!(off&coordinator)){
      if(!d){
        let t=s.slice();t[4]=2;t[5]=2;add(t,"durably decide abort");
        if(e===full||(mutant==="majority_commit"&&e.toString(2).replace(/0/g,"").length>=Math.floor(n/2)+1)){
          let u=s.slice();u[4]=1;u[5]=1;add(u,"durably decide commit");
        }
      }
      if(!pub&&d===1&&(r===full||mutant==="early_publish"))set(7,1,"publish completion");
    }
  }
  if(mutant!=="none")throw Error("undetected "+mutant);
  if(!commit||!abort||!preparedOffline||!lostAck||!partialCommit)throw Error("vacuous model");
  return {n,states:seen.size,edges,commit,abort,preparedOffline,lostAck,partialCommit};
}
const mutants=["forget_prepare","forget_decision","untrusted_commit","timeout_abort","early_receipt","majority_commit","early_publish"];
const results=[check(3),check(5),...mutants.map(m=>check(3,m))];
if(results[0].states!==1355||results[1].states!==57841||results.slice(2).some(x=>!x.bad))throw Error('model mismatch');
console.log(JSON.stringify(results,null,2));
