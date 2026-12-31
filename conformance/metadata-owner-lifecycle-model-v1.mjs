// Candidate bounded ownership profile; not production compiler refinement.
// Two actor-local resources, three slots, shared loans Copy only in this model.
// A consuming callable consumes its context on successful body admission;
// argument-evaluation failure leaves it live. No cross-actor transfer.
function verify() {
  const FREE=0,BOUND=1,DROPPED=2,RETIRED=3;
  const owner=h=>h===0?-1:(h-1)>>1;
  const unique=h=>h!==0&&h%2===0;
  const start={r:[FREE,FREE],h:[0,0,0]};
  const key=s=>JSON.stringify(s);
  const clone=s=>({r:s.r.slice(),h:s.h.slice()});
  const actions=[];
  for(let a=0;a<2;a++){
    actions.push(['retire',a,0,0]);
    for(let i=0;i<3;i++){
      for(const op of ['loan','own','drop','call','argfail','send'])actions.push([op,a,i,0]);
      for(let j=0;j<3;j++)if(j!==i)for(const op of ['move','copy'])actions.push([op,a,i,j]);
    }
  }
  function step(s,[op,a,i,j],mut=''){
    const t=clone(s),h=s.h[i],local=owner(h)===a;
    const live=s.h.some(v=>owner(v)===a);
    if(op==='retire'){
      if(s.r[a]===RETIRED||(live&&mut!=='retire-live'))return null;
      t.r[a]=RETIRED;return t;
    }
    if(op==='loan'||op==='own'){
      if(h||s.r[a]!==FREE)return null;
      if(op==='own'&&live&&mut!=='own-over-loan')return null;
      t.h[i]=2*a+(op==='loan'?1:2);
      if(op==='own')t.r[a]=BOUND;
      return t;
    }
    if(!h||(!local&&!(mut==='foreign-call'&&op==='call')))return null;
    if(op==='send')return mut==='send-local'?t:null;
    if(op==='move'||op==='copy'){
      if(s.h[j]||(op==='copy'&&unique(h)&&mut!=='copy-unique'))return null;
      t.h[j]=h;
      if(op==='move'&&mut!=='move-duplicates')t.h[i]=0;
      return t;
    }
    if(op==='argfail'&&mut!=='consume-on-argfail')return t;
    if(op==='call'&&!unique(h))return t;
    if(op==='drop'||op==='call'||op==='argfail'){
      if(unique(h))t.r[owner(h)]=DROPPED;
      t.h[i]=0;return t;
    }
    return null;
  }
  // Independent relational specification: derive admissibility from resource
  // facts, then construct expected successor by declarative slot edits.
  function oracle(s,[op,a,i,j]){
    const held=s.h.map((v,k)=>({v,k})).filter(x=>owner(x.v)===a);
    const source=held.find(x=>x.k===i);
    const empty=s.h[i]===0;
    const available=s.r[a]===FREE;
    const can={
      retire:s.r[a]!==RETIRED&&held.length===0,
      loan:available&&empty,
      own:available&&empty&&held.length===0,
      drop:!!source,call:!!source,argfail:!!source,send:false,
      move:!!source&&s.h[j]===0,
      copy:!!source&&s.h[j]===0&&!unique(source?.v??0)
    };
    if(!can[op])return null;
    const changes=new Map();
    let resource=s.r[a];
    if(op==='loan'||op==='own'){changes.set(i,2*a+(op==='loan'?1:2));if(op==='own')resource=BOUND;}
    if(op==='retire')resource=RETIRED;
    if(op==='move'||op==='copy'){changes.set(j,source.v);if(op==='move')changes.set(i,0);}
    if(op==='drop'||(op==='call'&&unique(source.v))){
      changes.set(i,0);if(unique(source.v))resource=DROPPED;
    }
    return {r:s.r.map((v,k)=>k===a?resource:v),h:s.h.map((v,k)=>changes.has(k)?changes.get(k):v)};
  }
  function invariant(s){
    for(let a=0;a<2;a++){
      const held=s.h.filter(v=>owner(v)===a);
      const u=held.filter(unique).length;
      if(s.r[a]===BOUND ? (u!==1||held.length!==1) : u!==0)return false;
      if((s.r[a]===DROPPED||s.r[a]===RETIRED)&&held.length)return false;
    }
    return true;
  }
  const seen=new Set([key(start)]),queue=[start];
  const mutations=['retire-live','own-over-loan','foreign-call','copy-unique','move-duplicates','consume-on-argfail','send-local'];
  const killed=new Set();let accepted=0,denied=0;
  for(let q=0;q<queue.length;q++){
    const s=queue[q];if(!invariant(s))throw Error('state invariant');
    for(const act of actions){
      const t=step(s,act),want=oracle(s,act);
      if(key(t)!==key(want))throw Error('transition mismatch '+key([s,act,t,want]));
      for(const m of mutations)if(!killed.has(m)&&key(step(s,act,m))!==key(want))killed.add(m);
      if(t===null){denied++;continue;}
      accepted++;
      if(!invariant(t))throw Error('successor invariant');
      const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
    }
  }
  if(killed.size!==mutations.length||accepted+denied!==queue.length*actions.length)throw Error('incomplete traversal');
  return {states:queue.length,actionsPerState:actions.length,accepted,denied,mutantsRejected:killed.size};
}
console.log(JSON.stringify(verify()));
