// Two immutable historical rosters and two transaction obligations.
// A proof is valid only in its originally committed roster domain.
// Abstract authenticated descriptor and durable snapshot; no Raft liveness.
import assert from 'node:assert/strict';
function explore(mode='correct'){
 // current roster, descriptor mask, tx old/new stage (0 absent,1 pending,
 // 2 committed,3 applied,4 acknowledged), durable snapshot mask, offline
 const initial=[1,1,0,0,0,0],q=[{s:initial,p:-1,e:'initial'}],seen=new Set([initial.join(',')]);
 let edges=0,recovered=0,retired=0;
 for(let i=0;i<q.length;i++){
  const {s}=q[i],[current,mask,a,b,snapshot,offline]=s;
  let why='';
  if(!(mask&(1<<(current-1))))why='current descriptor absent';
  if(a>=1&&a<4&&!(mask&1)||b>=1&&b<4&&!(mask&2))why='live obligation lost descriptor';
  if(why){const trace=[];for(let j=i;j>0;j=q[j].p)trace.push(q[j].e);return {mode,why,trace:trace.reverse()}}
  const add=(d,e)=>{const n=s.slice();for(const [k,v] of d)n[k]=v;edges++;const key=n.join(',');if(!seen.has(key)){seen.add(key);q.push({s:n,p:i,e})}};
  if(offline){recovered++;add([[1,snapshot],[5,0]],'recover compact snapshot');continue}
  if(current===1)add([[0,2],[1,mask|2]],'commit successor descriptor');
  for(const [j,v] of [[2,a],[3,b]]){
   if(v===0&&current===j-1)add([[j,1]],'create obligation '+j);
   if(v>=1&&v<4&&(mask&(1<<(j-2))))add([[j,v+1]],'advance obligation '+j);
  }
  if(current===2&&(mask&1)&&(a===0||a===4||mode==='retire_live')){retired++;add([[1,mask&~1]],'retire historical descriptor')}
  // Atomic snapshot cut: crash and restore without any intervening write.
  const saved=mode==='snapshot_current_only'?1<<(current-1):mask;
  add([[4,saved],[5,1]],'persist compact snapshot and crash');
 }
 if(mode!=='correct')throw Error('undetected '+mode);
 assert(recovered&&retired);return {mode,states:q.length,edges,recovered,retired};
}
console.log(JSON.stringify([explore(),...['retire_live','snapshot_current_only'].map(explore)],null,2));
console.log('THEATRE_ROSTER_RETENTION_PASS mutants=2 guest_atto=0');
