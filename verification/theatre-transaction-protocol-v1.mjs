// Bounded abstract protocol; not a Raft, storage, isolation or transport proof.
function check(n,mutant="none") {
  const full=(1<<n)-1;
  const start=[0,0,0,0,0,0,1]; // prepared, decision, applied, released, published, acknowledged, online
  const key=s=>s.join(",");
  const seen=new Set([key(start)]), queue=[[start,[]]];
  let edges=0;
  for(let k=0;k<queue.length;k++){
    const [s,trace]=queue[k], [p,d,a,r,o,h,online]=s;
    let why = d===1&&p!==full ? "commit without all prepares" :
      a!==0&&d!==1 ? "apply without commit" :
      r!==0&&d===0 ? "release without decision" :
      o&& (d!==1||a!==full) ? "publish before all effects applied" :
      h&&!o ? "ack without publication" : "";
    if(why)return {mutant,n,why,trace};
    const next=[];
    const add=(i,v,label)=>{const t=s.slice();t[i]=v;next.push([t,label])};
    add(6,1-online,online?"crash":"recover");
    if(online){
      for(let i=0;i<n;i++){
        let bit=1<<i;
        if(!d&&!(p&bit))add(0,p|bit,"prepare "+i);
        if((d===1||mutant==="early_apply")&&(p&bit)&&!(a&bit))add(2,a|bit,"apply "+i);
        if((d===2||(d===1&&(a&bit))||mutant==="early_release")&&(p&bit)&&!(r&bit))add(3,r|bit,"release "+i);
      }
      if(!d){
        add(1,2,"abort");
        if(p===full||(mutant==="majority_commit"&&p!==0&&p.toString(2).replace(/0/g,"").length>=Math.floor(n/2)+1))add(1,1,"commit");
      }
      if(!o&&(d===1&&a===full||mutant==="early_publish"&&p!==0))add(4,1,"publish");
      if(!h&&(o||mutant==="early_ack"))add(5,1,"ack");
    }
    for(const [t,label] of next){edges++;const z=key(t);if(!seen.has(z)){seen.add(z);queue.push([t,[...trace,label]])}}
  }
  if(mutant!=="none")throw Error("undetected mutant "+mutant);
  return {n,states:seen.size,edges,committed:queue.some(([s])=>s[1]===1&&s[5]===1),aborted:queue.some(([s])=>s[1]===2)};
}
const results=[check(3),check(5),...['majority_commit','early_apply','early_release','early_publish','early_ack'].map(m=>check(3,m))];
if(results.slice(0,2).some(x=>!x.committed||!x.aborted)||results.slice(2).some(x=>!x.why))throw Error('coverage failed');
console.log(JSON.stringify(results,null,2));
