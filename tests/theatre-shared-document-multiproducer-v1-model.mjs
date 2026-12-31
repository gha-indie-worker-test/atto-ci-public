// Two producers, two sequences each, one pending edit, epoch/generation <=2.
// Append/CAS reference, not OT/CRDT, provider or compiled guest evidence.
// Journal is ghost history; floor models receipt expiry, not physical deletion.
// Successful settlement is assumed authorized; auth and multi-event turns separate.
function explore(mut="none"){
 const init={epoch:1,gen:1,log:[],pending:null,ack:[0,0],floor:[0,0],snap:0};
 const key=s=>JSON.stringify(s), seen=new Set([key(init)]), q=[init]; let edges=0;
 const accepted=(s,p)=>s.log.filter(x=>x.p===p).length;
 const entry=(s,p,n)=>s.log.find(x=>x.p===p&&x.n===n);
 const check=s=>{
  const next=[1,1];
  for(let i=0;i<s.log.length;i++){const x=s.log[i];if(x.n!==next[x.p]++)return "noncontiguous or duplicate producer sequence";if(x.base!==i)return "stale document revision";if(x.e!==x.ce||x.g!==x.cg)return "stale activation committed";}
  if(s.snap>s.log.length)return "snapshot beyond journal";
  for(let p=0;p<2;p++)for(let n=1;n<=2;n++){
   const x=entry(s,p,n);if((s.ack[p]&(1<<(n-1)))&&!x)return "ack before commit";
   if(n<=s.floor[p]&&(!x||!(s.ack[p]&(1<<(n-1)))||s.log.indexOf(x)+1>s.snap))return "settled without acknowledged snapshot-covered receipt";
  }
  return null;
 };
 for(let i=0;i<q.length;i++){
  const s=q[i], bad=check(s);if(bad)return {bad,states:seen.size,edges};
  let failure=null;
  const emit=(change)=>{if(failure)return;const t=JSON.parse(key(s));change(t);const k=key(t);if(k===key(s))return;edges++;const b=check(t);if(b){failure=b;return}if(!seen.has(k)){seen.add(k);q.push(t)}};
  if(!s.pending)for(let p=0;p<2;p++){
    const a=accepted(s,p);
    for(let n=1;n<=2;n++){
      const x=entry(s,p,n);
      if(n<=s.floor[p]){if(mut==="expired_replay"&&x)failure="expired receipt returned";continue}
      if(x){for(const payload of [0,1]){
        if(payload!==x.payload&&mut!=="replay_mismatch")continue;
        if(payload!==x.payload){failure="changed payload replayed";continue}
        emit(t=>{t.ack[p]|=1<<(n-1)});
      }if(mut!=="duplicate")continue;}
      if(n!==a+1&&mut!=="sequence_gap"&&mut!=="duplicate")continue;
      if(s.log.length>=4)continue;
      // Payload is deliberately immutable per admitted operation; test mismatched replay separately.
      emit(t=>{t.pending={p,n,base:s.log.length,payload:0,e:s.epoch,g:s.gen};if(mut==="early_ack")t.ack[p]|=1<<(n-1)});
      if(mut==="stale_base"&&s.log.length>0)emit(t=>{t.pending={p,n,base:s.log.length-1,payload:0,e:s.epoch,g:s.gen}});
    }
  }
  if(s.pending){
    const x=s.pending;
    if((x.e===s.epoch||mut==="epoch_fence")&&(x.g===s.gen||mut==="gen_fence")&&(x.base===s.log.length||mut==="stale_base"))emit(t=>{t.log.push({...t.pending,ce:t.epoch,cg:t.gen});t.pending=null});
    emit(t=>{t.pending=null}); // crash before commit or rejected stale pending work
  }
  if(s.epoch<2)emit(t=>{t.epoch++});
  if(s.gen<2)emit(t=>{t.gen++});
  if(s.snap<s.log.length)emit(t=>{t.snap=t.log.length});
  for(let p=0;p<2;p++){
    const n=s.floor[p]+1,x=entry(s,p,n);
    if(x&&((s.ack[p]&(1<<(n-1)))||mut==="settle_unacked")&&(s.log.indexOf(x)+1<=s.snap||mut==="settle_uncovered"))emit(t=>{t.floor[p]=n});
    if(mut==="skip_prefix"&&s.floor[p]===0&&entry(s,p,2)&&(s.ack[p]&2)&&s.snap>=s.log.indexOf(entry(s,p,2))+1)emit(t=>{t.floor[p]=2});
  }
  if(failure)return {bad:failure,states:seen.size,edges};
 }
 return {bad:null,states:seen.size,edges};
}
const baseline=explore();
const mutants=["expired_replay","replay_mismatch","duplicate","sequence_gap","early_ack","stale_base","epoch_fence","gen_fence","settle_unacked","settle_uncovered","skip_prefix"].map(m=>({m,...explore(m)}));
if(baseline.bad||mutants.some(x=>!x.bad))throw Error(JSON.stringify({baseline,mutants}));
console.log(JSON.stringify({baseline,mutants,guest_atto:0}));
