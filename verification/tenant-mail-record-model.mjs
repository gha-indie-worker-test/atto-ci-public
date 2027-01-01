import assert from 'node:assert/strict';
// Bounded serialized model of trusted host mailbox accounting, not C# execution.
const owner=[0,0,1];
const initial=()=>({open:[true,true],queues:[[],[],[]],alive:[true,true,true],records:[0,0,0],bytes:[0,0,0],tenantRecords:[0,0],tenantBytes:[0,0],hostRecords:0,hostBytes:0});
const actions=[...owner.flatMap((_,a)=>['empty','data','dispatch','receive','tick','continuation','pump','retire'].map(op=>({a,op}))),...([0,1].map(t=>({t,op:'close'})))];
function step(s,action){const n=structuredClone(s);const {a,op}=action;if(op==='close'){if(!n.open[action.t])return null;n.open[action.t]=false;return n;}
 const t=owner[a], q=n.queues[a];if(!n.alive[a])return null;
 const charge=(r,b)=>{n.records[a]+=r;n.bytes[a]+=b;n.tenantRecords[t]+=r;n.tenantBytes[t]+=b;n.hostRecords+=r;n.hostBytes+=b;};
 if(['empty','data','dispatch'].includes(op)){const b=Number(op==='data');if(!n.open[t]||q.length>=2||n.tenantRecords[t]>=2||n.hostRecords>=3||n.tenantBytes[t]+b>1||n.hostBytes+b>2)return null;q.push(op);charge(1,b);}
 else if(['receive','tick','continuation','pump'].includes(op)){const dispatch=op!=='receive';if(!q.length||(q[0]==='dispatch')!==dispatch||(dispatch&&!n.open[t]))return null;charge(-1,-Number(q.shift()==='data'));}
 else if(op==='retire'){charge(-q.length,-q.filter(v=>v==='data').length);q.length=0;n.alive[a]=false;}
 return n;
}
function invariant(s){const rec=s.queues.map(q=>q.length),bytes=s.queues.map(q=>q.filter(v=>v==='data').length);assert.deepEqual(s.records,rec);assert.deepEqual(s.bytes,bytes);const sum=(v,t)=>v.reduce((acc,x,i)=>acc+(owner[i]===t?x:0),0);for(const t of [0,1]){assert.equal(s.tenantRecords[t],sum(rec,t));assert.equal(s.tenantBytes[t],sum(bytes,t));assert(s.tenantRecords[t]<=2&&s.tenantBytes[t]<=1);}assert.equal(s.hostRecords,rec.reduce((a,b)=>a+b));assert.equal(s.hostBytes,bytes.reduce((a,b)=>a+b));assert(s.hostRecords<=3&&s.hostBytes<=2);for(const a of [0,1,2])if(!s.alive[a])assert.equal(rec[a],0);}
const start=initial(),key=JSON.stringify,seen=new Set([key(start)]),queue=[start];let edges=0,accepted=0;for(const s of queue){invariant(s);for(const action of actions){const before=key(s),n=step(s,action);assert.equal(key(s),before);edges++;if(n){accepted++;invariant(n);const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n);}}}}
console.log(JSON.stringify({states:seen.size,edges,accepted,rejected:edges-accepted}));
