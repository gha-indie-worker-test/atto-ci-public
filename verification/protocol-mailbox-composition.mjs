// Bounded serialized projection of ProtocolMailboxV1 (not scheduler refinement).
// Fixed issuance limit three; 1 or 2 physical slots; at most one dispatch.
// A cancelled queued entry retains its slot until discard; active cancellation
// leaves physical debt until the callback returns or unwinds.
const events=['open','stop','poll','return_ok','return_wrong','fault',
  ...[0,1,2].flatMap(i=>['submit:'+i,'cancel:'+i,'complete:'+i,'abort:'+i])];
function initial(){return {closed:false,issued:0,queue:[],active:-1,debt:0,sessions:[]};}
function step(old,e,cap,mutant){
 const s={...old,queue:[...old.queue],sessions:old.sessions.map(r=>({...r}))};
 if(e==='open'){
   if(s.closed||s.issued===3)return null;
   s.issued++;s.sessions.push({phase:'owned',calls:0,replies:0});
 }else if(e==='stop'){
   if(s.closed)return null;
   s.closed=true;
   if(mutant!=='retain_owned_on_stop') for(const r of s.sessions) {
     if(r.phase==='owned'||r.phase==='success')r.phase='revoked';
   }
   for(const i of s.queue)s.sessions[i].phase='cancelled';
   s.debt-=s.queue.length;s.queue=[];
   if(s.active>=0){
     s.sessions[s.active].phase='cancel_active';
     if(mutant==='early_refund')s.debt--;
   }
 }else if(e==='poll'){
   if(s.closed||s.active>=0||!s.queue.length)return null;
   const i=s.queue.shift(),r=s.sessions[i];
   if(r.phase==='cancel_queued'&&mutant!=='run_cancelled'){
     r.phase='cancelled';s.debt--;
   }else{r.phase='active';r.calls++;s.active=i;}
 }else if(e==='return_ok'||e==='return_wrong'||e==='fault'){
   if(s.active<0)return null;
   const r=s.sessions[s.active];
   if(r.phase==='cancel_active'&&mutant!=='reply_cancelled')r.phase='cancelled';
   else if(e==='return_ok'||(e==='return_wrong'&&mutant==='accept_wrong')){
     r.phase='success';r.replies++;
   }else r.phase='failed';
   s.active=-1;s.debt--;
 }else{
   const [op,raw]=e.split(':');const i=Number(raw),r=s.sessions[i];
   if(!r)return null;
   if(op==='submit'&&r.phase==='owned'&&!s.closed){
     if(s.debt>=cap){
       r.phase='not_admitted';
       if(mutant==='refund_issuance')s.issued--;
     }else{r.phase='queued';s.queue.push(i);s.debt++;}
   }else if(op==='cancel'){
     if(r.phase==='queued'){r.phase='cancel_queued';if(mutant==='cancel_refund')s.debt--;}
     else if(r.phase==='active'){r.phase='cancel_active';if(mutant==='early_refund')s.debt--;}
     else return null;
   }else if(op==='complete'&&r.phase==='success'&&!s.closed)r.phase='completed';
   else if(op==='abort'&&r.phase==='owned'&&!s.closed)r.phase='aborted';
   else return null;
 }
 return s;
}
function check(old,s,e,cap){
 if(s.issued!==s.sessions.length||s.issued<old.issued||s.issued>3)return 'issuance conservation';
 if(s.debt!==s.queue.length+Number(s.active>=0)||s.debt<0||s.debt>cap)return 'physical debt conservation';
 const ids=[...s.queue,...(s.active>=0?[s.active]:[])];
 if(new Set(ids).size!==ids.length)return 'duplicate physical ownership';
 if(s.closed&&s.queue.length)return 'STOP retained queued records';
 for(let i=0;i<s.sessions.length;i++){
   const r=s.sessions[i],prev=old.sessions[i];
   if(s.closed&&['owned','success'].includes(r.phase))return 'STOP retained owned session authority';
   if(r.calls>1||r.replies>1||r.replies>r.calls)return 'duplicate execution or successor';
   if(prev&&r.calls>prev.calls&&prev.phase!=='queued')return 'cancelled operation executed';
   if(prev&&r.replies>prev.replies&&(prev.phase!=='active'||e!=='return_ok'))return 'invalid successor';
   if(s.queue.includes(i)!==['queued','cancel_queued'].includes(r.phase))return 'queue association';
   if((s.active===i)!==['active','cancel_active'].includes(r.phase))return 'active association';
 }
 return null;
}
function explore(cap,mutant){
 const start=initial(),work=[start],paths=[[]],seen=new Set([JSON.stringify(start)]);
 let edges=0,denied=0,ready=0;
 for(let i=0;i<work.length;i++){
   const s=work[i];
   if(s.closed&&s.debt===0)ready++;
   for(const e of events){
     const t=step(s,e,cap,mutant);if(!t){denied++;continue;}edges++;
     const why=check(s,t,e,cap);if(why)return {why,trace:[...paths[i],e]};
     const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);work.push(t);paths.push([...paths[i],e]);}
   }
 }
 return {states:work.length,edges,denied,ready};
}
const baseline=[1,2].map(c=>explore(c,'correct'));
if(baseline.some(x=>x.why))throw Error(JSON.stringify(baseline));
const mutants=Object.fromEntries(['early_refund','run_cancelled','reply_cancelled','accept_wrong','refund_issuance','cancel_refund','retain_owned_on_stop'].map(m=>[m,explore(1,m)]));
for(const [m,r] of Object.entries(mutants))if(!r.why)throw Error('surviving mutant '+m);
console.log(JSON.stringify({baseline,mutants}));
