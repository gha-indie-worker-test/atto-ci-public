// Two producers, two events per turn, two commands per producer. Abstract settlement and receiver acceptance; no pruning.
function verifyProducer(){
 const initial={h:0,snap:0,p:[{a:0,f:0},{a:0,f:0}],r:[]},max=2;
 const modes=["acceptGap","replayExpired","replayDuplicate","wrongStream","skipSnapshot","skipAck","splitCommit","forgetFloor","missingManifest"];
 const clone=s=>JSON.parse(JSON.stringify(s));
 function edges(s,m="none"){
  const out=[],emit=(op,t,ok=true)=>out.push({op,t,ok});
  if(s.snap<s.h)emit("snapshot",{...clone(s),snap:s.h});
  for(let i=0;i<2;i++)for(let n=1;n<=max;n++){
   const p=s.p[i],allowed=n===p.a+1&&n>p.f;
   if(allowed||m==="acceptGap"&&n>p.a||m==="replayExpired"&&n<=p.f||m==="replayDuplicate"&&n>p.f&&n<=p.a){
    const t=clone(s);t.h+=2;t.p[i].a=n;t.r.push({i,n,first:t.h-1,last:t.h,ack:false,manifest:m!=="missingManifest"});if(m==="splitCommit")t.p[i].a=p.a;
    emit("commit",t,allowed);
   }
   if(n>p.f&&n<=p.a){
    const rs=s.r.filter(r=>r.i===i&&r.n>p.f&&r.n<=n);
    const coverage=rs.length===n-p.f&&rs.every(r=>r.last<=s.snap);
    const settled=rs.every(r=>r.ack&&r.manifest);
    if((coverage||m==="skipSnapshot")&&(settled||m==="skipAck")){
     const t=clone(s);t.p[m==="wrongStream"?1-i:i].f=n;emit("settle",t,coverage&&settled&&m!=="wrongStream");
    }
   }
  }
  for(let j=0;j<s.r.length;j++)if(!s.r[j].ack){const t=clone(s);t.r[j].ack=true;emit("ack",t);}
  const t=clone(s);if(m==="forgetFloor")t.p.forEach(p=>p.f=0);emit("crash",t);
  return out;
 }
 function valid(s,e){
  const t=e.t;if(!e.ok||t.h!==2*t.r.length||t.snap>t.h||t.h<s.h||t.snap<s.snap)return false;
  for(let i=0;i<2;i++){
   const p=t.p[i];if(p.a<s.p[i].a||p.f<s.p[i].f||p.f>p.a||p.a>max)return false;
   const rs=t.r.filter(r=>r.i===i);
   if(rs.length!==p.a||rs.some((r,j)=>r.n!==j+1||!r.manifest||r.n<=p.f&&(!r.ack||r.last>t.snap)))return false;
  }
  return t.r.every((r,i)=>r.first===2*i+1&&r.last===2*i+2);
 }
 const q=[initial],seen=new Set([JSON.stringify(initial)]),witnesses=Object.fromEntries(modes.map(x=>[x,0]));let transitions=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(const e of edges(s)){if(!valid(s,e))throw Error(e.op);transitions++;const k=JSON.stringify(e.t);if(!seen.has(k)){seen.add(k);q.push(e.t);}}for(const m of modes)for(const e of edges(s,m))if(!valid(s,e))witnesses[m]++;}
 if(Object.values(witnesses).some(n=>n===0))throw Error(JSON.stringify(witnesses));return {states:q.length,transitions,witnesses};
}
console.log(JSON.stringify(verifyProducer(),null,2));
