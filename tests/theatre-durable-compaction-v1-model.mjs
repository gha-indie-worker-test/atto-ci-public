// Bounded two-producer model: settlement and compaction are distinct. Journal is never deleted.
function verifyCompaction(){
 const init={head:0,snapshot:0,p:[{a:0,s:0,c:0},{a:0,s:0,c:0}],rows:[],history:[],journal:[]};
 const modes=["beyondSettlement","forgetCursor","splitDelete","splitCursor","deleteOther","removeJournal","acceptExpired","ignoreAck"];
 const clone=s=>JSON.parse(JSON.stringify(s));
 function edges(s,m="none"){
  const out=[],emit=(op,t,ok=true)=>out.push({op,t,ok});
  if(s.snapshot<s.head)emit("snapshot",{...clone(s),snapshot:s.head});
  for(let i=0;i<2;i++){
    const p=s.p[i];
    if(p.a<2){const t=clone(s);t.head++;t.p[i].a++;const row={i,n:t.p[i].a,v:t.head,ack:false};t.rows.push(row);t.history.push({i,n:row.n,v:row.v});t.journal.push(t.head);emit("commit",t);}
    if(m==="acceptExpired"&&p.s){const t=clone(s);t.head++;t.journal.push(t.head);t.rows.push({i,n:p.s,v:t.head,ack:false});emit("expired commit",t,false);}
    for(let n=p.s+1;n<=p.a;n++){
      const rs=s.rows.filter(r=>r.i===i&&r.n>p.s&&r.n<=n);
      const allowed=rs.length===n-p.s&&rs.every(r=>r.ack&&r.v<=s.snapshot);
      if(allowed||m==="ignoreAck"&&rs.every(r=>r.v<=s.snapshot)){const t=clone(s);t.p[i].s=n;emit("settle",t,allowed);}
    }
    for(let n=p.c+1;n<=p.a;n++)if(n<=p.s||m==="beyondSettlement"){
      const t=clone(s);const target=t.rows.filter(r=>r.i===i&&r.n<=n);
      if(m!=="splitDelete")t.rows=t.rows.filter(r=>!(r.i===i&&r.n<=n));
      if(m!=="splitCursor")t.p[i].c=n;
      if(m==="deleteOther")t.rows=t.rows.filter(r=>r.i===i);
      if(m==="removeJournal")t.journal=t.journal.filter(v=>!target.some(r=>r.v===v));
      emit("compact",t,n<=p.s);
    }
  }
  for(let j=0;j<s.rows.length;j++)if(!s.rows[j].ack){const t=clone(s);t.rows[j].ack=true;emit("ack",t);}
  const crash=clone(s);if(m==="forgetCursor")crash.p.forEach(p=>p.c=0);emit("crash",crash);
  return out;
 }
 function valid(s,e){
  const t=e.t;if(!e.ok||t.head!==t.history.length||t.journal.length!==t.head||t.snapshot>t.head||t.journal.some((v,i)=>v!==i+1))return false;
  for(let i=0;i<2;i++){
   const p=t.p[i],old=s.p[i];if(p.c>p.s||p.s>p.a||p.a>2||p.c<old.c||p.s<old.s||p.a<old.a)return false;
   const history=t.history.filter(r=>r.i===i);
   const rs=t.rows.filter(r=>r.i===i);
   if(history.length!==p.a||history.some((r,j)=>r.n!==j+1)||rs.length!==p.a-p.c)return false;
   for(let n=p.c+1;n<=p.a;n++){const r=rs.find(r=>r.n===n);if(!r||r.v!==history[n-1].v||n<=p.s&&(!r.ack||r.v>t.snapshot))return false;}
  }
  return true;
 }
 const q=[init],seen=new Set([JSON.stringify(init)]),witnesses=Object.fromEntries(modes.map(x=>[x,0]));let transitions=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(const e of edges(s)){if(!valid(s,e))throw Error(e.op);transitions++;const key=JSON.stringify(e.t);if(!seen.has(key)){seen.add(key);q.push(e.t);}}for(const m of modes)for(const e of edges(s,m))if(!valid(s,e))witnesses[m]++;}
 if(Object.values(witnesses).some(x=>x===0))throw Error(JSON.stringify(witnesses));return {states:q.length,transitions,witnesses};
}
console.log(JSON.stringify(verifyCompaction(),null,2));
