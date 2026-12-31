// MODEL ONLY: fixed historical subscriber roster per immutable event, trusted exact-incarnation acknowledgement, durable effects. No production membership/abandonment or liveness theorem.
function explore(bug="none"){
  // event 0 roster A@1,B@1; event 1 roster A@2,B@1.
  // Every publication pins exact subscription incarnations, not current group.
  const roster=[3,6],q=[{s:[0,0,0,0,0,0,0,0],p:-1,e:"initial"}],seen=new Set([q[0].s.join(",")]),cover={};let edges=0;
  // state: rotated,published,applied0,applied1,ack0,ack1,pruned,offline
  for(let j=0;j<q.length;j++){
    const {s}=q[j],[rot,pub,e0,e1,a0,a1,pruned,offline]=s;
    const effects=[e0,e1],acks=[a0,a1];
    const bad=(why,attempt)=>{const trace=[];for(let k=j;k>=0;k=q[k].p)trace.push(q[k].e);return{bug,why,attempt,trace:trace.reverse()}};
    const add=(e,c)=>{const t=s.slice();for(const [k,v] of c)t[k]=v;edges++;cover[e]=(cover[e]||0)+1;const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:j,e})}};
    for(let i=0;i<2;i++){
      if(effects[i]&~roster[i])return bad("effect delivered to wrong incarnation");
      if(acks[i]&~effects[i])return bad("ack without matching durable effect");
      if((pruned&(1<<i))&&(acks[i]&roster[i])!==roster[i])return bad("pruned historical obligation");
    }
    if(!(pub&1))add("publish old roster",[[1,pub|1]]);
    if(!rot&&(pub&1))add("reincarnate A",[[0,1]]);
    if(rot&&!(pub&2))add("publish new roster",[[1,pub|2]]);
    add(offline?"recover publisher":"crash publisher",[[7,1-offline]]);
    for(let i=0;i<2;i++)if(pub&(1<<i)){
      for(let k=0;k<3;k++){
        const bit=1<<k;
        if((roster[i]&bit)||bug==="current_roster"&&rot&&k===2&&i===0){
          if(!(effects[i]&bit))add("deliver event "+i+" incarnation "+k,[[2+i,effects[i]|bit]]);
          else cover["dedup late replay"]=(cover["dedup late replay"]||0)+1;
        }
        if(!offline&&(effects[i]&bit)&&!(acks[i]&bit))add("persist ack",[[4+i,acks[i]|bit]]);
      }
      if(bug==="alias_ack"&&i===0&&(e1&4)&&!(a0&1)&&!offline)add("substitute new A for old A",[[4,a0|1]]);
      const complete=(acks[i]&roster[i])===roster[i];
      const current=rot?6:3;
      if(!offline&&!(pruned&(1<<i))&&(complete||bug==="any_ack"&&acks[i]||bug==="forget_old"&&rot&&i===0&&(acks[i]&(roster[i]&current))===(roster[i]&current)))add("prune event "+i,[[6,pruned|(1<<i)]]);
    }
  }
  if(bug!=="none")throw Error("undetected "+bug);
  for(const e of ["publish old roster","reincarnate A","publish new roster","persist ack","prune event 0","prune event 1","dedup late replay","crash publisher","recover publisher"])if(!cover[e])throw Error("vacuous "+e);
  return{bug,states:q.length,edges,cover};
}
console.log(JSON.stringify(['none','current_roster','alias_ack','any_ack','forget_old'].map(explore),null,2));
