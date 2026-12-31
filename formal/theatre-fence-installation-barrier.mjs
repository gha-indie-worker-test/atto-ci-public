// MODEL ONLY: immutable commit, independent durable resource fences, takeover barrier, stable resource effect dedup. No network/provider or liveness theorem.
function explore(n,bug="none"){
 const full=(1<<n)-1,initial=[0,0,0,0,0,0,0],q=[{s:initial,p:-1,e:"initial"}],seen=new Set([initial.join(",")]);let edges=0;const cover={};
 // phase 0 old active, 1 takeover pending, 2 new active. installed/acked masks,
 // adopted mask, delivered old effects, delivered new effects, online.
 // For this immutable commit, each resource effect has stable dedup identity.
 for(let j=0;j<q.length;j++){
  const {s}=q[j],[phase,installed,acked,adopted,old,newer,offline]=s;
  const fault=why=>{let trace=[];for(let k=j;k>=0;k=q[k].p)trace.push(q[k].e);return{n,bug,why,trace:trace.reverse()}};
  if(phase===2&&installed!==full)return fault("new authority active before all sinks fenced");
  if(acked&~installed)return fault("ack without durable fence");
  if(adopted&~installed)return fault("adoption without fence");
  if(old&newer)return fault("duplicate resource effect");
  if(newer&~adopted)return fault("new effect before adoption");
  const add=(e,changes)=>{const t=s.slice();for(const [k,v] of changes)t[k]=v;edges++;cover[e]=(cover[e]||0)+1;const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:j,e})}};
  if(phase===0)add("begin takeover",[[0,1]]);
  add(offline?"restart":"crash",offline?[[6,0]]:phase===1?[[6,1],[2,0]]:[[6,1]]);
  if(phase===1&&!offline&&(acked===full||bug==="early_activate"&&acked))add("activate successor",[[0,2]]);
  for(let i=0;i<n;i++){
   const bit=1<<i;
   if(phase!==0&&!offline&&!(installed&bit))add("persist fence",[[1,installed|bit]]);
   if(phase!==0&&!offline&&!(acked&bit)&&((installed&bit)||bug==="early_ack"))add("ack fence",[[2,acked|bit]]);
   if(phase===2&&!offline&&!(adopted&bit)&&(installed&bit))add("adopt",[[3,adopted|bit]]);
   // Delayed old operations may execute BEFORE their resource fence, even
   // during takeover. They can never execute after durable fence installation.
   if(!(old&bit)&&!(newer&bit)&&(!(installed&bit)||bug==="stale_old")){
    if(installed&bit)return {...fault("old effect after resource fence"),attempted:"old effect at resource "+i};
    add("old effect",[[4,old|bit]]);
   }
   if(phase===2&&(adopted&bit)&&!(newer&bit)&&(!(old&bit)||bug==="lost_dedup"))add("new effect",[[5,newer|bit]]);
   if(phase===2&&(adopted&bit)&&(old&bit))cover["dedup replay"]=(cover["dedup replay"]||0)+1;
  }
 }
 if(bug!=="none")throw Error("undetected "+bug);
 for(const e of ["begin takeover","persist fence","ack fence","activate successor","adopt","old effect","new effect","dedup replay","crash","restart"])if(!cover[e])throw Error("vacuous "+e);
 return{n,states:q.length,edges,cover};
}
function run(){const results=[];for(const n of [2,3])for(const bug of ["none","early_activate","early_ack","stale_old","lost_dedup"])results.push(explore(n,bug));return results}
console.log(JSON.stringify(run(),null,2));
