import assert from 'node:assert/strict';
import fs from 'node:fs';
// Bounded interval search. Sequence numbers order observations, not ledger calls.
export function check(rows,n,a,b,round,limit=100000){
 const invalid=()=>({status:'INVALID'});if(!Array.isArray(rows)||!Number.isInteger(n)||n<1||n>4||![0,1,2,4].includes(a)||![0,1,2,4].includes(b)||!Number.isInteger(round)||round<0||round>3||!Number.isSafeInteger(limit)||limit<1)return invalid();
 if(rows.length>64)return {status:'INCONCLUSIVE',reason:'event bound'};
 const ops=[],open=Array(n).fill(-1),stage=Array(n).fill('new'),settles=Array(n).fill(0),annotated=[];let overlap=0,active=0;
 for(let i=0;i<rows.length;i++){
  if(!Array.isArray(rows[i])||rows[i].length!==5)return invalid();
  const [seq,id,k,p,v]=rows[i];if(seq!==i+1||!Number.isInteger(id)||id<0||id>=n)return invalid();
  const charge=[4*(1+id%2),8*(1+(id+1)%2)];let op=-1;
  if(k==='I'||k==='S'){
   if(open[id]>=0||(k==='I'?(stage[id]!=='new'||p!==charge[0]||v!==charge[1]):(!['active','settled'].includes(stage[id])||p!==0||v!==0)))return invalid();
   op=ops.length;ops.push({id,k,charge,ok:null});open[id]=op;if(active++)overlap++;
  }else if(k==='R'||k==='T'){
   op=open[id];if(op<0||ops[op].k!==(k==='R'?'I':'S')||p!==0||![0,1].includes(v))return invalid();
   if(k==='T'&&(v!==Number(stage[id]==='active')||++settles[id]>2))return invalid();
   ops[op].ok=v;open[id]=-1;active--;stage[id]=k==='R'?(v?'active':'denied'):'settled';
  }else if(['A','F','X'].includes(k)){
   if(stage[id]!=='active'||open[id]>=0||![0,1].includes(p)||v!==charge[p])return invalid();
  }else return invalid();
  annotated.push({id,k,p,v,op});
 }
 if(active||stage.some((x,id)=>x==='settled'?settles[id]!==2:x!=='denied')||ops.length>12)return invalid();
 const cap=[8*a,16*b],dead=new Set();let visited=0,budget=false;
 function search(i,mask,s){
  if(++visited>limit){budget=true;return false;}
  if(i===annotated.length)return mask===(1<<ops.length)-1&&s.every(o=>o.d===0&&o.live.every(x=>x===0));
  const key=JSON.stringify([i,mask,s]);if(dead.has(key))return false;
  // Linearize an invoked but not yet completed operation at this gap.
  for(let j=0;j<ops.length;j++){
   if(mask&(1<<j))continue;const o=ops[j];
   // Invocation index strictly precedes current gap; response cannot precede it.
   if(!annotated.slice(0,i).some(e=>e.op===j&&(e.k==='I'||e.k==='S')))continue;
   const t=s[o.id],used=[0,1].map(p=>s.reduce((sum,x,id)=>sum+x.d*[4*(1+id%2),8*(1+(id+1)%2)][p],0));
   const ok=o.k==='I'?t.d===0&&!t.ever&&s.reduce((sum,x)=>sum+x.d,0)<2&&o.charge.every((x,p)=>x+used[p]<=cap[p]):t.d===1&&t.live.every(x=>x===0)&&(t.failed||t.next===2);
   if(Number(ok)!==o.ok)continue;
   const next=s.slice();if(ok)next[o.id]={...t,d:o.k==='I'?1:0,ever:true};
   if(search(i,mask|1<<j,next))return true;if(budget)return false;
  }
  const e=annotated[i],t=s[e.id];let next=s;
  if(e.k==='R'||e.k==='T'){if(!(mask&1<<e.op)){dead.add(key);return false;}}
  if(['A','F','X'].includes(e.k)){
   if(!t.d){dead.add(key);return false;}const q={...t,live:[...t.live]};
   if(e.k==='F'){if(q.live[e.p]!==e.v||!(q.failed||q.next===2)){dead.add(key);return false;}q.live[e.p]=0;}
   else {if(q.failed||q.next!==e.p||e.k!==((e.id+round)%3===e.p+1?'X':'A')){dead.add(key);return false;}if(e.k==='A'){q.live[e.p]=e.v;q.next++;}else q.failed=true;}
   next=s.slice();next[e.id]=q;
  }
  if(search(i+1,mask,next))return true;dead.add(key);return false;
 }
 const result=search(0,0,Array.from({length:n},()=>({d:0,ever:false,live:[0,0],next:0,failed:false})));
 return {status:result?'LINEARIZABLE':budget?'INCONCLUSIVE':'NOT_LINEARIZABLE',visited,overlap};
}
function controls(){
 const seq=x=>x.map((e,i)=>[i+1,...e]);
 const denied=seq([[0,'I',4,16],[0,'R',0,0]]);
 assert.equal(check(denied,1,1,1,0).status,'NOT_LINEARIZABLE');
 const valid=seq([[0,'I',4,16],[0,'R',0,1],[0,'A',0,4],[0,'A',1,16],[0,'F',0,4],[0,'F',1,16],[0,'S',0,0],[0,'T',0,1],[0,'S',0,0],[0,'T',0,0]]);
 assert.equal(check(valid,1,1,1,0).status,'LINEARIZABLE');
 assert.equal(check(valid,1,0,1,0).status,'NOT_LINEARIZABLE');
 const missing=valid.filter(e=>!(e[2]==='F'&&e[3]===1)).map((e,i)=>[i+1,...e.slice(1)]);
 assert.equal(check(missing,1,1,1,0).status,'NOT_LINEARIZABLE');
 assert.equal(check(valid,1,1,1,0,1).status,'INCONCLUSIVE');
 const double=seq([[0,'I',4,16],[1,'I',8,8],[0,'R',0,1],[1,'R',0,1],[0,'A',0,4],[0,'A',1,16],[1,'X',0,8],[0,'F',0,4],[0,'F',1,16],[0,'S',0,0],[0,'T',0,1],[0,'S',0,0],[0,'T',0,0],[1,'S',0,0],[1,'T',0,1],[1,'S',0,0],[1,'T',0,0]]);
 assert.equal(check(double,2,1,1,0).status,'NOT_LINEARIZABLE');
 assert.equal(check(double,2,2,2,0).status,'LINEARIZABLE');
}
if(process.argv[2]){
 controls();
 let rows=null,key,cases=0,attempts=0,grants=0,allocs=0,frees=0,overlap=0,negative=0,visited=0;
 for(const line of fs.readFileSync(process.argv[2],'utf8').trimEnd().split('\n')){
  const v=line.split(' ');if(v[0]==='C'){assert.equal(rows,null);key=v.slice(1).map(Number);rows=[];}
  else if(v[0]==='D'){assert(rows);const r=check(rows,...key);assert.equal(r.status,'LINEARIZABLE',JSON.stringify({key,r}));cases++;attempts+=key[0];overlap+=r.overlap;visited+=r.visited;grants+=rows.filter(e=>e[2]==='R'&&e[4]===1).length;allocs+=rows.filter(e=>e[2]==='A').length;frees+=rows.filter(e=>e[2]==='F').length;
   for(const mutate of [x=>{x[0][0]++;},x=>{x[0][1]=key[0];},x=>{x.find(e=>e[2]==='R')[4]=2;},x=>{x.splice(x.findIndex(e=>e[2]==='R'),1);x.forEach((e,i)=>e[0]=i+1);}]){const bad=structuredClone(rows);mutate(bad);assert.notEqual(check(bad,...key).status,'LINEARIZABLE');negative++;}
   rows=null;
  }else{assert(rows);rows.push([Number(v[0]),Number(v[1]),v[2],Number(v[3]),Number(v[4])]);}
 }
 assert.equal(rows,null);assert.equal(cases,192);assert.equal(attempts,576);assert.equal(allocs,frees);assert.equal(negative,768);assert(overlap>0);console.log(JSON.stringify({cases,attempts,grants,allocs,frees,overlap,negative,visited}));
}
