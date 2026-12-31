// Bounded physical receipt accounting model, not a C++ or scheduler proof.
// Two records/two bytes; up to three issued records per generation, two generations.
// Status: queued Q, held H, dropped-with-debt D, acknowledged A, discarded X, legacy L.
const events=['send0','send2','poll','legacy','close','abort','restart','restart_drained',
  ...[1,2].flatMap(g=>[0,1,2].flatMap(i=>['ack:'+g+':'+i,'drop:'+g+':'+i]))];
function initial(){return {g:1,closed:false,records:[],q:0,qb:0,h:0,hb:0};}
function step(old,e,mutant){
  const s={...old,records:old.records.map(r=>({...r}))};
  const q=s.records.find(r=>r.status==='Q');
  if(e==='send0'||e==='send2'){
    const b=Number(e.slice(-1));
    if(s.closed||s.records.length===3||s.q+s.h>=2||s.qb+s.hb+b>2)return null;
    s.records.push({b,status:'Q'});s.q++;s.qb+=b;
  }else if(e==='poll'||e==='legacy'){
    if(!q)return null;
    s.q--;s.qb-=q.b;
    q.status=e==='poll'?'H':'L';
    if(e==='poll'&&mutant!=='refund_poll'){
      if(q.b||mutant!=='ignore_empty')s.h++;
      s.hb+=q.b;
    }
  }else if(e==='close'){
    if(s.closed)return null;s.closed=true;
  }else if(e==='abort'){
    if(s.closed&&!s.q)return null;
    s.closed=true;
    for(const r of s.records)if(r.status==='Q')r.status='X';
    s.q=0;s.qb=0;
    if(mutant==='abort_refund'){s.h=0;s.hb=0;}
  }else if(e==='restart'||e==='restart_drained'){
    if(s.g===2||(s.h&&mutant!=='restart_held')||
       (e==='restart_drained'&&(!s.closed||s.q)))return null;
    s.g++;s.closed=false;s.records=[];s.q=0;s.qb=0;s.h=0;s.hb=0;
  }else{
    const [op,g,i]=e.split(':');const r=s.records[Number(i)];
    if((Number(g)!==s.g&&mutant!=='ignore_generation')||!r||r.status!=='H')return null;
    r.status=op==='ack'?'A':'D';
    if(op==='ack'||mutant==='drop_refund'){s.h--;s.hb-=r.b;}
  }
  return s;
}
function invariant(old,s,e){
  const queued=s.records.filter(r=>r.status==='Q');
  const debt=s.records.filter(r=>r.status==='H'||r.status==='D');
  const sum=xs=>xs.reduce((a,r)=>a+r.b,0);
  if(s.q!==queued.length||s.qb!==sum(queued)||s.h!==debt.length||s.hb!==sum(debt))
    return 'record/accounting mismatch';
  if(s.q+s.h>2||s.qb+s.hb>2)return 'capacity exceeded';
  if(s.g!==old.g&&old.records.some(r=>r.status==='H'||r.status==='D'))return 'restart with physical debt';
  if(e.includes(':')&&Number(e.split(':')[1])!==old.g)return 'stale receipt changed state';
  return null;
}
function explore(mutant){
  const start=initial(),work=[start],paths=[[]],seen=new Set([JSON.stringify(start)]);
  let transitions=0,denied=0,ready=0,stranded=0;
  for(let i=0;i<work.length;i++){
    const s=work[i];
    if(s.closed&&!s.q&&!s.h)ready++;
    if(s.records.some(r=>r.status==='D'))stranded++;
    for(const e of events){
      const t=step(s,e,mutant);
      if(!t){denied++;continue;}
      transitions++;
      const reason=invariant(s,t,e);
      if(reason)return {reason,trace:[...paths[i],e]};
      const k=JSON.stringify(t);
      if(!seen.has(k)){seen.add(k);work.push(t);paths.push([...paths[i],e]);}
    }
  }
  return {states:work.length,transitions,denied,ready,stranded};
}
const baseline=explore('correct');
if(baseline.reason)throw Error(JSON.stringify(baseline));
const mutants=Object.fromEntries(['refund_poll','ignore_empty','abort_refund','restart_held','ignore_generation','drop_refund'].map(m=>[m,explore(m)]));
for(const [m,v] of Object.entries(mutants))if(!v.reason)throw Error('surviving mutant '+m);
console.log(JSON.stringify({baseline,mutants}));
