// Finite abstract gate-serialized reference, not a native memory-model proof.
const CAP=2, MAX=4, P=2;
const initial={head:0,tail:0,closed:false,slots:[null,null],ledger:[]};
const key=JSON.stringify, assert=(ok,m)=>{if(!ok)throw Error(m)};
const actions=[{op:'close'},{op:'drain'}];
for(let p=0;p<P;p++){actions.push({op:'reserve',p});for(let t=0;t<MAX;t++)for(const op of ['begin','revoke','finish'])actions.push({op,p,t});}
function step(s,a,mut=''){
 const n=JSON.parse(key(s));
 if(a.op==='close'){if(s.closed)return null;n.closed=true;return n;}
 if(a.op==='reserve'){
  if((s.closed&&mut!=='admit-closed')||s.tail===MAX||s.tail-s.head===CAP||s.slots.some(x=>x&&x.p===a.p&&['r','w'].includes(x.phase)))return null;
  const t=n.tail++;n.slots[t%CAP]={t,p:a.p,phase:'r',pending:false,writer:false};n.ledger.push('live');return n;
 }
 if(a.op==='drain'){
  if(s.head===s.tail)return null;let t=s.head,x=s.slots[t%CAP];
  if(!['ready','cancel'].includes(x.phase)){
   if(mut!=='skip-head'||s.tail-s.head!==2)return null;t++;x=s.slots[t%CAP];if(!['ready','cancel'].includes(x.phase))return null;
  }
  n.ledger[t]=x.phase;n.slots[t%CAP]=null;n.head++;return n;
 }
 const x=s.slots[a.t%CAP];if(!x||(x.t!==a.t&&mut!=='stale-ticket')||(x.p!==a.p&&mut!=='foreign-owner'))return null;
 const y=n.slots[a.t%CAP];
 if(a.op==='begin'&&x.phase==='r'){y.phase='w';y.writer=true;return n;}
 if(a.op==='revoke'){
  if(x.phase==='r'){y.phase='cancel';return n;}
  if(x.phase==='w'){y.pending=true;if(mut==='early-revoke')y.phase='cancel';return n;}
 }
 if(a.op==='finish'&&x.phase==='w'){y.writer=false;y.phase=x.pending&&mut!=='ignore-pending'?'cancel':'ready';return n;}
 return null;
}
function check(s,n,a){
 assert(n.head>=s.head&&n.tail>=s.tail&&n.head<=n.tail&&n.tail<=MAX,'counter');
 assert(n.tail-n.head<=CAP,'capacity');if(s.closed)assert(n.closed&&n.tail===s.tail,'close');
 assert(n.ledger.length===n.tail,'ledger length');
 for(let t=0;t<n.tail;t++){
  if(t<n.head)assert(['ready','cancel'].includes(n.ledger[t]),'FIFO settlement');
  else {const x=n.slots[t%CAP];assert(x&&x.t===t&&n.ledger[t]==='live','live authority');assert(x.writer===(x.phase==='w'),'writer ownership');}
  if(t<s.head)assert(s.ledger[t]===n.ledger[t],'terminal immutable');
 }
 assert(n.slots.filter(Boolean).length===n.tail-n.head,'occupancy');
 for(const x of s.slots.filter(x=>x?.writer)){
  if(a.op==='finish'&&a.t===x.t&&a.p===x.p){const y=n.slots[x.t%CAP];assert(y&&!y.writer&&y.phase===(x.pending?'cancel':'ready'),'ack settlement');}
  else {const y=n.slots[x.t%CAP];assert(y&&y.t===x.t&&y.writer&&y.phase==='w','no reuse during writer');}
 }
}
const seen=new Set([key(initial)]),q=[initial];let checks=0,accepted=0,closed=0,rankChecks=0,blocked=0,stale=0;
const mutants=Object.fromEntries(['admit-closed','skip-head','stale-ticket','foreign-owner','early-revoke','ignore-pending'].map(x=>[x,0]));
const debt=s=>s.tail-s.head+s.slots.filter(x=>x&&['r','w'].includes(x.phase)).length;
for(let i=0;i<q.length;i++){
 const s=q[i];if(s.closed){closed++;if(s.head<s.tail){const x=s.slots[s.head%CAP];let a={op:'drain'};if(x.phase==='r')a={op:'revoke',p:x.p,t:x.t};else if(x.phase==='w'){a={op:'finish',p:x.p,t:x.t};blocked++;assert(!step(s,{op:'drain'}),'active writer blocks FIFO');}const n=step(s,a);assert(n&&debt(n)===debt(s)-1,'conditional rank');rankChecks++;}}
 for(const a of actions){checks++;const n=step(s,a);if(a.t!==undefined){const x=s.slots[a.t%CAP];if(!x||x.t!==a.t||x.p!==a.p){stale++;assert(!n,'stale or foreign ticket');}}if(n){accepted++;check(s,n,a);const id=key(n);if(!seen.has(id)){seen.add(id);q.push(n);}}for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;}
}
assert(Object.values(mutants).every(x=>x>0),'mutants');console.log(JSON.stringify({states:seen.size,checks,accepted,closed,rankChecks,blocked,stale,mutants}));
