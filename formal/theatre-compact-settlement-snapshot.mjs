// Bounded application snapshot refinement: two immutable transactions,
// two participants each. Durable snapshot + committed suffix, no Raft election,
// arbitrary store rollback, or network liveness. No history retained in snapshot.
import assert from 'node:assert/strict';
const initial=[0,0,0,0,0, 0,0,0,0,0];
const key=s=>s.join(',');
const events=[];
for(let t=0;t<2;t++){
 for(let bit of [1,2]){events.push([t,'prepare',bit]);events.push([t,'apply',bit])}
 for(let op of ['commit','abort','publish','deliver'])events.push([t,op,0]);
}
function step(s,[t,op,b]){
 const i=t*5,[p,d,a,o,e]=s.slice(i,i+5);let v=s.slice();
 switch(op){
 case 'prepare':if(d!==0)return null;v[i]=p|b;break;
 case 'commit':if(d!==0||p!==3)return null;v[i+1]=1;break;
 case 'abort':if(d!==0)return null;v[i+1]=2;break;
 case 'apply':if(d!==1||(p&b)===0)return null;v[i+2]=a|b;break;
 case 'publish':if(d!==1||a!==3)return null;v[i+3]=1;break;
 case 'deliver':if(!o)return null;v[i+4]=1;break;
 default:throw Error(op);
 }
 return v;
}
function encode(s,mode){
 const rows=[s.slice(0,5),s.slice(5)];
 for(const r of rows){
  if(mode==='drop_prepare'&&r[1]===0)r[0]=0;
  if(mode==='drop_decision')r[1]=0;
  if(mode==='drop_applied')r[2]=0;
  if(mode==='drop_outbox')r[3]=0;
  if(mode==='drop_dedup')r[4]=0;
 }
 return JSON.stringify({version:1,rows});
}
function decode(b){
 const x=JSON.parse(b);
 assert.equal(x.version,1);assert.equal(x.rows.length,2);
 return x.rows.flat();
}
const states=[initial],seen=new Set([key(initial)]);
let edges=0,pending=0,settled=0;
for(let i=0;i<states.length;i++){
 const s=states[i];
 if([0,5].some(j=>s[j]!==0&&s[j+1]===0))pending++;
 if(s[4]&&s[9])settled++;
 for(const e of events){const n=step(s,e);if(!n)continue;edges++;if(!seen.has(key(n))){seen.add(key(n));states.push(n)}}
}
let suffixChecks=0;
for(const s of states){
 const recovered=decode(encode(s,'correct'));assert.deepEqual(recovered,s);
 // Explore every legal committed suffix from every possible snapshot cut;
 // compare the real abstract replay with the snapshot-recovered replay.
 const q=[[s,recovered]],visited=new Set([key(s)]);
 for(let i=0;i<q.length;i++){
  const [a,b]=q[i];assert.deepEqual(b,a);
  for(const e of events){
   const n=step(a,e),m=step(b,e);assert.deepEqual(m,n);suffixChecks++;
   if(n&&!visited.has(key(n))){visited.add(key(n));q.push([n,m])}
  }
 }
}
const mutants=['drop_prepare','drop_decision','drop_applied','drop_outbox','drop_dedup'];
const counterexamples=mutants.map(mode=>{
 const s=states.find(s=>key(decode(encode(s,mode)))!==key(s));
 assert(s,'undetected '+mode);
 return {mode,before:s,recovered:decode(encode(s,mode))};
});
assert(pending&&settled&&suffixChecks);
console.log(JSON.stringify({states:states.length,edges,pending,settled,suffixChecks,counterexamples},null,2));
console.log('THEATRE_COMPACT_SNAPSHOT_MODEL_PASS mutants=5 guest_atto=0');
