// Bounded SC model of two independent host endpoints; no OS, timing or guest refinement.
function verify(){
 const check=(b,m)=>{if(!b)throw Error(m)};
 // Each descriptor has at most one accepted record, and one final flush.
 // W = active write, F = active flush, R = ready for flush, Q = physical quiet.
 // Logical outcome P pending, O OK, E write/flush failure, T timeout.
 const initial=(out,err)=>({sealed:false,expired:false,fd:[out,err].map(n=>({phase:n?'W':'R',result:'P',writes:n,flushes:0,delivered:0})),published:false});
 const copy=s=>JSON.parse(JSON.stringify(s));
 const key=s=>JSON.stringify(s);
 function state(s){
  for(const x of s.fd){
   check(x.writes>=x.delivered&&x.writes<=1&&x.flushes<=1,'record/flush bound');
   check(x.phase!=='F'||x.flushes===1&&s.sealed,'flush without seal');
   if(x.result==='O')check(x.phase==='Q'&&x.flushes===1&&x.delivered===x.writes,'success before physical flush');
   if(x.phase==='W')check(x.delivered===0,'write retired early');
   if(s.expired)check(x.result!=='P','deadline not settled');
  }
  if(s.published)check(s.fd.every(x=>x.result!=='P'),'exit before outcome');
 }
 function edges(s){
  const list=[],add=(op,fn)=>{const t=copy(s);fn(t);list.push([op,t]);};
  if(!s.sealed)add('seal-both',t=>{t.sealed=true;});
  if(s.sealed&&!s.expired&&s.fd.some(x=>x.result==='P'))add('deadline',t=>{
   t.expired=true;for(const x of t.fd)if(x.result==='P'){x.result='T';if(x.phase==='R')x.phase='Q';}
  });
  for(let i=0;i<2;i++){
   const x=s.fd[i],tag=op=>op+':'+i;
   if(x.phase==='W'){
    for(const success of [true,false])add(tag(success?'write-ok':'write-fail'),t=>{
     const q=t.fd[i];if(success)q.delivered++;
     if(q.result==='T')q.phase='Q';
     else if(success)q.phase='R';
     else{q.phase='Q';q.result='E';}
    });
   }
   if(s.sealed&&x.phase==='R'&&x.result==='P')add(tag('start-flush'),t=>{t.fd[i].phase='F';t.fd[i].flushes++;});
   if(x.phase==='F')for(const success of [true,false])add(tag(success?'flush-ok':'flush-fail'),t=>{
    const q=t.fd[i];q.phase='Q';if(q.result==='P')q.result=success?'O':'E';
   });
  }
  if(!s.published&&s.sealed&&s.fd.every(x=>x.result!=='P'))add('publish',t=>{t.published=true;});
  return list;
 }
 function edge(s,op,t){
  state(t);check(!s.sealed||t.sealed,'reopen');check(!s.expired||t.expired,'deadline revoked');check(!s.published||t.published,'exit revoked');
  for(let i=0;i<2;i++){
   const x=s.fd[i],y=t.fd[i];
   if(x.result!=='P')check(y.result===x.result,'terminal result changed');
   if(x.phase==='W'||x.phase==='F')if(op==='deadline')check(y.phase===x.phase,'early physical retirement');
   if(x.result==='T')check(y.flushes===x.flushes,'flush started after timeout');
   if(y.result==='O'&&x.result!=='O')check(op==='flush-ok:'+i,'fabricated flush receipt');
   if(op.includes(':')&&!op.endsWith(':'+i))check(JSON.stringify(x)===JSON.stringify(y),'peer interference');
  }
  if(op==='deadline')check(t.fd.every(x=>x.result!=='P'),'unsettled deadline');
 }
 const seen=new Map(),work=[];
 for(const a of [0,1])for(const b of [0,1]){const s=initial(a,b);seen.set(key(s),s);work.push(s);}
 let transitions=0,late=0,logicalBeforePhysical=0,independent=0;
 for(let i=0;i<work.length;i++){
  const s=work[i];state(s);
  if(s.published&&s.fd.some(x=>x.phase!=='Q'))logicalBeforePhysical++;
  const es=edges(s);
  for(const [op,t] of es){
   edge(s,op,t);transitions++;
   if(op.includes(':')){const i=Number(op.at(-1));if(s.fd[i].result==='T')late++;if(op.startsWith('start-flush')&&s.fd[1-i].phase==='W')independent++;}
   const k=key(t);if(!seen.has(k)){seen.set(k,t);work.push(t);}
  }
 }
 const controls=[
  ['premature-success',s=>s.sealed&&s.fd[0].phase==='F','publish',t=>{t.fd[0].result='O';}],
  ['timeout-retires-write',s=>s.sealed&&s.fd[0].phase==='W'&&s.fd[0].result==='P','deadline',t=>{t.expired=true;t.fd.forEach(q=>{if(q.result==='P')q.result='T';});t.fd[0].phase='Q';}],
  ['late-success-overwrites-timeout',s=>s.fd[0].phase==='F'&&s.fd[0].result==='T','flush-ok:0',t=>{t.fd[0].phase='Q';t.fd[0].result='O';}],
  ['flush-starts-after-timeout',s=>s.fd[0].result==='T'&&s.fd[0].phase==='Q'&&s.fd[0].flushes===0,'start-flush:0',t=>{t.fd[0].phase='F';t.fd[0].flushes++;}],
  ['publish-pending',s=>s.sealed&&s.fd.some(x=>x.result==='P'),'publish',t=>{t.published=true;}],
  ['peer-write-corruption',s=>s.fd[0].phase==='W'&&s.fd[1].phase==='W','write-ok:0',t=>{t.fd[0].phase='R';t.fd[0].delivered++;t.fd[1].phase='R';t.fd[1].delivered++;}]
 ];
 for(const [n,find,op,mutate] of controls){const s=work.find(find);check(s,'unreachable '+n);const t=copy(s);mutate(t);let caught=false;try{edge(s,op,t);}catch{caught=true;}check(caught,'surviving '+n);}
 check(late>0&&logicalBeforePhysical>0&&independent>0,'vacuous');
 return {states:work.length,transitions,late,logicalBeforePhysical,independent,mutationsRejected:controls.length,guestExecutions:0};
}
console.log(JSON.stringify(verify()));
