// Bounded abstract reference, not a production runtime. Two clients, one slot,
// two policy epochs; revocation and reissue are distinct atomic operations.
import assert from 'node:assert/strict';
const N=2;
const initial=()=>({epoch:0,policy:0,token:true,gen:0,slot:-1,used:0,admitted:[0,0],clients:Array.from({length:N},()=>({phase:0,epoch:-1,gen:-1,handle:0,charged:0,released:false}))});
function successors(s,cap,costs,mutation=''){
 const out=[];
 const add=(kind,fn)=>{const t=structuredClone(s);fn(t);out.push([kind,t]);};
 if(s.policy===0)add('revoke',t=>{t.policy=1;t.epoch=1;t.token=false;});
 if(s.policy===1)add('reissue',t=>{t.policy=2;t.token=true;});
 for(let i=0;i<N;i++){
  const c=s.clients[i],cost=costs[i];
  if(c.phase===0)add('load',t=>{Object.assign(t.clients[i],{phase:1,epoch:s.epoch,gen:s.gen});});
  if(c.phase===1){
   const stale=(c.epoch!==s.epoch&&mutation!=='stale-policy')||(c.gen!==s.gen&&mutation!=='stale-slot');
   if(stale)add('retry',t=>{t.clients[i].phase=0;});
   else if((s.policy!==1&&s.token||mutation==='revoked-admit'&&s.policy===1)&&s.slot===-1&&cost>0&&cost<=cap-s.used){
    add('admit',t=>{t.token=false;t.gen++;t.slot=i;t.used+=cost;t.admitted[t.epoch]++;Object.assign(t.clients[i],{phase:2,handle:t.gen,charged:cost});});
   }else add('reject',t=>{t.clients[i].phase=2;});
  }
  if(c.handle>0){
   const valid=s.slot===i&&c.handle===s.gen&&!c.released;
   if(valid||mutation==='stale-release'&&s.slot!==-1){
    add('release',t=>{const owner=t.slot;t.used-=t.clients[owner].charged;t.slot=-1;t.clients[i].released=true;if(mutation==='restore-approval'&&t.policy!==1)t.token=true;});
   }else if(mutation==='duplicate-refund'&&c.released){add('release',t=>{t.used-=c.charged;});}
   else add('denied-release',()=>{});
  }
 }
 return out;
}
function invariant(s,cap){
 assert(s.used>=0&&s.used<=cap,'budget range');
 const active=s.clients.map((c,i)=>({c,i})).filter(({c})=>c.handle>0&&!c.released);
 assert(active.length<=1,'active count');
 assert.equal(s.used,active.reduce((a,{c})=>a+c.charged,0),'conservation');
 assert.equal(s.slot,active.length?active[0].i:-1,'slot ownership');
 if(active.length)assert.equal(active[0].c.handle,s.gen,'live generation');
 assert(s.admitted.every(n=>n<=1),'single-use per epoch');
 assert.equal(s.gen,s.admitted[0]+s.admitted[1],'generation monotonicity');
 assert.equal(s.token,s.policy!==1&&s.admitted[s.epoch]===0,'approval consumption');
}
function explore(cap,costs,mutation=''){
 const first=initial(),q=[first],seen=new Set([JSON.stringify(first)]),counts={};
 for(let k=0;k<q.length;k++){
  const s=q[k]; invariant(s,cap);
  for(const [kind,t] of successors(s,cap,costs,mutation)){
   counts[kind]=(counts[kind]??0)+1;
   if(kind==='admit'){
    const i=t.slot;assert(s.policy!==1&&s.token,'revoked admission');
    assert.equal(s.clients[i].epoch,s.epoch,'stale policy generation');
    assert.equal(s.clients[i].gen,s.gen,'stale reservation generation');
   }
   if(kind==='release')assert(s.slot>=0&&t.clients[s.slot].released&&!s.clients[s.slot].released,'wrong or duplicate release');
   if(kind==='denied-release'||kind==='reject'||kind==='retry'){
    for(const field of ['epoch','policy','token','gen','slot','used','admitted'])assert.deepEqual(t[field],s[field],'denial changed '+field);
   }
   invariant(t,cap);
   const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);}
  }
 }
 return {states:q.length,counts};
}
const summary={cases:0,states:0,edges:0,actions:{}};
for(let cap=0;cap<=4;cap++)for(let a=0;a<=4;a++)for(let b=0;b<=4;b++){
 const r=explore(cap,[a,b]);summary.cases++;summary.states+=r.states;
 for(const [k,v] of Object.entries(r.counts)){summary.actions[k]=(summary.actions[k]??0)+v;summary.edges+=v;}
}
assert.equal(summary.cases,125);for(const k of ['revoke','reissue','load','retry','admit','reject','release','denied-release'])assert(summary.actions[k]>0,'missing '+k);
const mutants={};for(const m of ['stale-policy','stale-slot','revoked-admit','stale-release','restore-approval','duplicate-refund']){
 try{explore(4,[2,2],m);}catch(e){if(e.code!=='ERR_ASSERTION')throw e;mutants[m]=e.message.split('\n')[0];}
 if(m==='stale-slot'){assert(!mutants[m],'reassess bounded redundancy');mutants[m]='SURVIVED: single-use epoch guard subsumes admission slot check in this bound';}
 else assert(mutants[m],'surviving mutation '+m);
}
console.log(JSON.stringify({...summary,mutants}));
