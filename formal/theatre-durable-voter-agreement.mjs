// Bounded single-slot Paxos-style agreement, NOT a Raft log model.
// Three voters, two uniquely owned ballots, two possible values.
// Promises/accepted state durable; authenticated proof snapshots abstracted.
const pop=x=>{let n=0;while(x){x&=x-1;n++}return n};
function explore(mode="correct"){
 // Each voter: promise, accepted ballot, value. Two frozen proposer choices.
 // Historical accepted masks for each ballot/value survive crashes.
 const n=3,initial=[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
 const q=[{s:initial,p:-1,e:"start"}],seen=new Set([initial.join(",")]);
 let edges=0,adoptions=0,decided=0,blocked=0;
 for(let i=0;i<q.length;i++){
  const {s}=q[i],a=pop(s[11])>=2||pop(s[13])>=2,b=pop(s[12])>=2||pop(s[14])>=2;
  if(a&&b){const trace=[];for(let j=i;j>0;j=q[j].p)trace.push(q[j].e);return {mode,why:"two values chosen",trace:trace.reverse()}}
  if(a||b)decided++;
  if(s[10]===1)adoptions++;
  const add=(delta,e)=>{const t=s.slice();for(const [k,v] of delta)t[k]=v;edges++;const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:i,e})}};
  for(let ballot=1;ballot<=2;ballot++){
   const choice=8+ballot;
   for(let v=0;v<n;v++){
    const p=v*3;
    if(s[p]<ballot)add([[p,ballot]],"durable promise "+v+" b"+ballot);
    if(s[choice]&&s[p]===ballot){
      const value=s[choice],hist=11+(ballot-1)*2+(value-1);
      if(s[p+1]!==ballot||s[p+2]!==value)add([[p+1,ballot],[p+2,value],[hist,s[hist]|1<<v]],"durable accept "+v+" b"+ballot+" v"+value);
    }else if(s[choice]&&s[p]>ballot){
      blocked++;
      if(mode==="stale_accept"){const value=s[choice],hist=11+(ballot-1)*2+(value-1);add([[p+1,ballot],[p+2,value],[hist,s[hist]|1<<v]],"stale accept "+v)}
    }
   }
   if(!s[choice]){
    for(let mask=1;mask<8;mask++){
     if(pop(mask)<2&&mode!=="minority_prepare")continue;
     let highest=0,value=ballot,valid=true;
     for(let v=0;v<n;v++)if(mask&(1<<v)){
      const p=v*3;if(s[p]!==ballot){valid=false;break}
      if(s[p+1]>highest){highest=s[p+1];if(mode!=="ignore_prior")value=s[p+2]}
     }
     if(valid)add([[choice,value]],"freeze authenticated prepare majority b"+ballot+" v"+value);
    }
   }
  }
  if(mode==="lose_durable_state")for(let v=0;v<n;v++){let p=v*3;if(s[p])add([[p,0],[p+1,0],[p+2,0]],"crash loses durable state "+v)}
 }
 if(mode!=="correct")throw Error("undetected "+mode);
 if(!adoptions||!decided||!blocked)throw Error("vacuous");
 return {mode,states:q.length,edges,adoptions,decided,blocked};
}
const result=[explore(),...["ignore_prior","minority_prepare","stale_accept","lose_durable_state"].map(explore)];
console.log(JSON.stringify(result,null,2));
