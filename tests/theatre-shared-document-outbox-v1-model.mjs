// Two outbox intents; one pending capacity, two activation generations.
// Stable receiver identity/deduplication is an assumed cooperating receiver contract.
// Network send attempts may repeat. No external authentication, actual transport,
// storage, guest ABI, liveness or distributed exactly-once claim.
function explore(mut="none"){
 const initial={rev:0,rows:[],gen:1,ticket:null,receipt:null,remote:[0,0],acks:[]};
 const key=s=>JSON.stringify(s),seen=new Set([key(initial)]),q=[initial];let edges=0;
 function check(s){
  if(s.rows.length!==s.rev)return "commit/outbox atomicity";
  if(s.remote.some((n,i)=>n>1||n>0&&i>=s.rev))return "external effect not deduplicated or uncommitted";
  for(let i=0;i<s.rows.length;i++)if(s.rows[i].ack&&s.remote[i]!==1)return "ack without receiver acceptance";
  if(s.acks.some(x=>x.ticket!==x.owner))return "stale generation acknowledged";
  if(s.rows.filter(x=>!x.ack).length>1)return "pending quota exceeded";
  return null;
 }
 for(let i=0;i<q.length;i++){
  const s=q[i];let bad=check(s);if(bad)return {bad,states:seen.size,edges};
  function emit(f){const t=JSON.parse(key(s));f(t);const k=key(t);if(k===key(s))return;edges++;if(!seen.has(k)){seen.add(k);q.push(t)}}
  if(s.rev<2&&(s.rows.every(x=>x.ack)||mut==="quota")){
   emit(t=>{t.rev++;if(mut!=="partial_commit")t.rows.push({ack:false})});
  }
  if(s.gen<2)emit(t=>{t.gen++}); // old network tickets may survive replacement
  if(!s.ticket)for(let n=0;n<(mut==="uncommitted_send"?2:s.rev);n++){
   if(!s.rows[n]?.ack)emit(t=>{t.ticket={n,g:t.gen}});
  }
  if(s.ticket){
   emit(t=>{const {n,g}=t.ticket;t.remote[n]=mut==="duplicate_effect"?t.remote[n]+1:1;t.receipt={n,g};t.ticket=null});
   emit(t=>{t.ticket=null}); // dropped before remote acceptance
  }
  if(s.receipt){
   const {n,g}=s.receipt;
   if((g===s.gen||mut==="stale_ack")&&s.rows[n]&&!s.rows[n].ack)emit(t=>{t.rows[n].ack=true;t.acks.push({ticket:g,owner:t.gen});t.receipt=null});
   emit(t=>{t.receipt=null}); // lost reply, retry with same stable identity
  }
  if(mut==="early_ack")for(let n=0;n<s.rev;n++)if(!s.rows[n].ack)emit(t=>{t.rows[n].ack=true});
 }
 return {bad:null,states:seen.size,edges};
}
const baseline=explore();
const mutants=["quota","partial_commit","uncommitted_send","duplicate_effect","stale_ack","early_ack"].map(m=>({m,...explore(m)}));
if(baseline.bad||mutants.some(x=>!x.bad))throw Error(JSON.stringify({baseline,mutants}));
console.log(JSON.stringify({baseline,mutants,guest_atto:0}));
