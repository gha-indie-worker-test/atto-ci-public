// Bounded Theatre placement/policy model: two nodes, one logical actor, two slots and epochs; atomic directory and effect fence assumed.
// Run: node models/theatre-supervisor-placement-policy-v1.mjs
function verify(){
 // Two nodes, one logical actor, two placement epochs, two request slots.
 // 0 fresh,1 admitted,2 suspended,3 uncertain,4 committed,5 rejected.
 const init={owner:0,epoch:1,connected:[true,true],policy:1,retired:false,frozen:false,rs:[0,0],node:[-1,-1],ep:[0,0],pin:[0,0],effects:[0,0],receipt:[0,0]};
 const ops=["disconnect0","disconnect1","connect0","connect1","freeze","move","forceMove","replacePolicy","retire","admit0","admit1","suspend0","suspend1","commit0","commit1","resolve0","resolve1","reject0","reject1","retry0","retry1"];
 const live=x=>x===1||x===2||x===3;
 const mutants=["cached_authority","partition_commit","drop_uncertainty","retry_uncertain","mixed_policy","early_retire","unfenced_move","duplicate_effect"];
 function step(s,op,m){
  const t=JSON.parse(JSON.stringify(s)),i=Number(op.slice(-1)),k=op.slice(0,-1);
  if(k==="disconnect")t.connected[i]=false;if(k==="connect")t.connected[i]=true;
  if(op==="freeze"&&s.epoch===1&&s.connected[s.owner])t.frozen=true;
  if(op==="move"&&s.epoch===1&&(s.frozen||m==="unfenced_move")&&s.connected[0]&&s.connected[1]&&!s.rs.some(live)){t.owner=1;t.epoch=2;t.frozen=false;}
  if(op==="forceMove"&&s.epoch===1&&s.frozen&&s.connected[1]&&!s.connected[0]){
   t.owner=1;t.epoch=2;t.frozen=false;
   for(let j=0;j<2;j++)if(s.rs[j]===1||s.rs[j]===2)t.rs[j]=m==="drop_uncertainty"?5:3;
  }
  if(op==="replacePolicy"&&s.policy===1)t.policy=2;
  if(op==="retire"&&s.policy===2&&(!s.rs.some((r,j)=>live(r)&&s.pin[j]===1)||m==="early_retire"))t.retired=true;
  if(k==="admit"&&s.rs[i]===0&&!s.frozen&&s.connected[s.owner]){t.rs[i]=1;t.node[i]=s.owner;t.ep[i]=s.epoch;t.pin[i]=s.policy;}
  if(k==="suspend"&&s.rs[i]===1)t.rs[i]=2;
  if(k==="commit"&&(s.rs[i]===1||s.rs[i]===2||s.rs[i]===3&&m==="cached_authority"||s.rs[i]===4&&m==="duplicate_effect")&&(s.ep[i]===s.epoch&&s.node[i]===s.owner||m==="cached_authority")&&(s.connected[s.node[i]]||m==="partition_commit")){
   t.rs[i]=4;t.effects[i]++;t.receipt[i]=s.epoch;if(m==="mixed_policy")t.pin[i]=s.policy;
  }
  // Reconciliation is modeled as an authoritative no-effect finding, not a timeout or ACK.
  if(k==="resolve"&&s.rs[i]===3&&s.connected[s.owner]){t.rs[i]=5;}
  if(k==="reject"&&s.rs[i]===1&&s.ep[i]===s.epoch&&s.connected[s.owner])t.rs[i]=5;
  if(k==="retry"&&s.rs[i]===3&&m==="retry_uncertain"){t.rs[i]=1;t.ep[i]=s.epoch;t.node[i]=s.owner;t.pin[i]=s.policy;}
  return t;
 }
 function check(s,op,t){
  if(t.epoch!==t.owner+1)return "directory identity mismatch";
  if(t.epoch!==s.epoch&&!s.frozen)return "unfenced migration";
  for(let i=0;i<2;i++){
   if(t.effects[i]>1)return "duplicate effect";
   if(t.effects[i]>s.effects[i]&&(s.ep[i]!==s.epoch||s.node[i]!==s.owner||!s.connected[s.node[i]]))return "effect without current placement authority";
   if(t.effects[i]!==Number(t.rs[i]===4))return "effect accounting";
   if(s.rs[i]===3&&t.rs[i]!==3&&!(op==="resolve"+i&&t.rs[i]===5))return "uncertain result replayed or settled without reconciliation";
   if(s.rs[i]===4||s.rs[i]===5)if(t.rs[i]!==s.rs[i])return "terminal result changed";
   if(s.rs[i]&&t.pin[i]!==s.pin[i])return "request policy snapshot changed";
   if(t.retired&&live(t.rs[i])&&t.pin[i]===1)return "policy retired before cleanup/reconciliation";
   if(op==="forceMove"&&t.epoch!==s.epoch&&(s.rs[i]===1||s.rs[i]===2)&&t.rs[i]!==3)return "unresolved old work lost at failover";
   if(t.effects[i]&&t.receipt[i]!==t.ep[i])return "commit receipt epoch mismatch";
  }
  return null;
 }
 function explore(m){
  const q=[{s:init,parent:-1,op:""}],seen=new Set([JSON.stringify(init)]);let transitions=0;const witnesses={migration:false,uncertainty:false,reconciled:false,newCommit:false,oldPolicyPinned:false};
  for(let j=0;j<q.length;j++){const s=q[j].s;
   if(s.epoch===2)witnesses.migration=true;
   if(s.epoch===2&&s.rs.includes(3))witnesses.uncertainty=true;
   if(s.epoch===2&&s.rs.some((r,i)=>r===5&&s.ep[i]===1))witnesses.reconciled=true;
   if(s.epoch===2&&s.receipt.includes(2))witnesses.newCommit=true;
   if(s.policy===2&&s.rs.some((r,i)=>live(r)&&s.pin[i]===1))witnesses.oldPolicyPinned=true;
   for(const op of ops){const t=step(s,op,m),err=check(s,op,t);transitions++;if(err){const trace=[op];for(let k=j;k>0;k=q[k].parent)trace.push(q[k].op);return {err,trace:trace.reverse()};}const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,parent:j,op});}}
  }return {states:seen.size,transitions,witnesses};
 }
 const baseline=explore("none");if(baseline.err||!Object.values(baseline.witnesses).every(Boolean))throw Error(JSON.stringify(baseline));
 const detected={};for(const m of mutants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}return {baseline,detected};
}
console.log(JSON.stringify(verify(), null, 2));
