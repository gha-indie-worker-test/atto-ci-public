// Finite independent host model, not provider refinement or guest execution.
function checkBatchJournal(){
 const batches=[[1],[-1],[1,2],[2,1]], ids=["a","b"], max=3;
 const initial={epoch:1,events:[],receipts:[],outbox:[]};
 const actions=[{kind:"rotate"}];
 for(const epoch of [1,2])for(const rev of [0,1,2,3])for(const id of ids)for(const payload of batches)for(const outcome of ["commit","rollback","lost"])actions.push({kind:"append",epoch,rev,id,payload,outcome});
 const key=JSON.stringify, clone=x=>JSON.parse(key(x));
 function step(s,a,m){
  const t=clone(s);
  if(a.kind==="rotate"){t.epoch=2;return [t,"ROTATED"];}
  if(a.epoch!==s.epoch)return [t,"STALE"];
  const old=s.receipts.find(x=>x.id===a.id);
  if(old)return [t,key(m==="unordered" ? [...old.payload].sort():old.payload)===key(m==="unordered"?[...a.payload].sort():a.payload)?"DUPLICATE":"CONFLICT"];
  if(a.rev!==s.events.length)return [t,"REVISION"];
  if(a.payload.length>max-s.events.length&&m!=="noCapacity")return [t,"LIMIT"];
  if(a.outcome==="rollback"&&m!=="partialRollback")return [t,"ROLLED_BACK"];
  const first=s.events.length+1, payload=m==="partialBatch"?a.payload.slice(0,1):a.payload;
  for(const delta of payload){const seq=t.events.length+1;t.events.push({seq,id:a.id,epoch:a.epoch,delta});if(m!=="noOutbox")t.outbox.push({seq,id:a.id});}
  t.receipts.push({id:a.id,payload:a.payload,first,last:first+a.payload.length-1});
  return [t,a.outcome==="lost"?"UNKNOWN":a.outcome==="rollback"?"ROLLED_BACK":"COMMITTED"];
 }
 function violation(s,a,t,status){
  if(t.events.length>max)return "capacity";
  if(key(t.events.slice(0,s.events.length))!==key(s.events))return "prefix";
  if(t.events.some((e,i)=>e.seq!==i+1))return "contiguity";
  if(key(t.outbox)!==key(t.events.map(e=>({seq:e.seq,id:e.id}))))return "outbox";
  let cursor=1;const seen=new Set();
  for(const r of t.receipts){if(seen.has(r.id)||r.first!==cursor||r.last<r.first)return "receipt boundary";seen.add(r.id);const events=t.events.slice(r.first-1,r.last);if(events.length!==r.payload.length||key(events.map(e=>e.delta))!==key(r.payload)||events.some(e=>e.id!==r.id||e.epoch!==events[0].epoch))return "batch atomicity";cursor=r.last+1;}
  if(cursor!==t.events.length+1)return "unreceipted event";
  if(a.kind==="rotate")return null;
  if(a.epoch!==s.epoch)return status==="STALE"&&key(s)===key(t)?null:"fence";
  const prior=s.receipts.find(x=>x.id===a.id);
  if(prior)return status===(key(prior.payload)===key(a.payload)?"DUPLICATE":"CONFLICT")&&key(s)===key(t)?null:"ordered retry";
  if(a.rev!==s.events.length)return status==="REVISION"&&key(s)===key(t)?null:"CAS";
  if(a.payload.length>max-s.events.length)return status==="LIMIT"&&key(s)===key(t)?null:"capacity refusal";
  if(a.outcome==="rollback")return status==="ROLLED_BACK"&&key(s)===key(t)?null:"rollback";
  return t.events.length===s.events.length+a.payload.length&&status===(a.outcome==="lost"?"UNKNOWN":"COMMITTED")?null:"commit";
 }
 function explore(m){const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);let transitions=0;for(let i=0;i<queue.length;i++){const {s,trace}=queue[i];for(const a of actions){const [t,status]=step(s,a,m);transitions++;const bad=violation(s,a,t,status);if(bad)return {violation:bad,trace:[...trace,a]};const k=key(t);if(!seen.has(k)){seen.add(k);queue.push({s:t,trace:[...trace,a]});}}}return {states:seen.size,transitions,violation:null};}
 const correct=explore(null);if(correct.violation)throw Error(key(correct));const mutants={};for(const m of ["unordered","noCapacity","partialRollback","partialBatch","noOutbox"]){const r=explore(m);if(!r.violation)throw Error("surviving mutant "+m);mutants[m]=r;}
 return {correct,mutants,actionCount:actions.length,bounds:{epochs:2,ids:2,batchShapes:batches,maxEvents:max,completionModes:3}};
}
console.log(JSON.stringify(checkBatchJournal(),null,2));
