// Bounded host model, not allocator, runtime or timing evidence.
import assert from 'node:assert/strict';
const N=2, ALL=3, LIMIT=3, bit=i=>1<<i;
const init={phase:0,a:0,d:0,r:0,p:0,m:0,b:0,e:[0,0],g:[0,0],w:[0,0],charge:0};
// Independent DFS oracle, includes suspended-frame/pin roots.
function live(s){const todo=[];let result=0;for(let i=0;i<N;i++)if((s.r|s.p)&bit(i))todo.push(i);
  while(todo.length){const i=todo.pop(),x=bit(i);if(result&x)continue;result|=x;for(let j=0;j<N;j++)if(s.e[i]&bit(j))todo.push(j);}return result;}
function invariant(s){let charge=0;
  if((s.a&s.d)||((s.r|s.p)&~s.a)||(s.m&~s.a)||(s.b&~s.m))return false;
  for(let i=0;i<N;i++){const x=bit(i);if((s.a|s.d)&x){if(!s.w[i])return false;charge+=s.w[i];}else if(s.w[i])return false;
    if((s.e[i]&~s.a)||(!(s.a&x)&&s.e[i]))return false;
    if(s.phase===1&&(s.b&x)&&(s.e[i]&~s.m))return false;}
  return charge===s.charge&&charge<=LIMIT&&s.charge>=0&&(!(s.phase===1)||!((s.r|s.p)&~s.m));}
function* next(s,mutant){
  const reachable=live(s);
  if(s.phase===0)yield ['start',{...s,phase:1,m:s.r|(mutant==='omit_suspended'?0:s.p),b:0}];
  if(s.phase===1){
    yield ['abort',{...s,phase:0,m:0,b:0}]; // metadata failure: no release or debit
    if(s.m===s.b||mutant==='early_sweep'){
      const dead=s.a&~s.m,a=s.a&~dead;
      yield ['logical_sweep',{...s,phase:0,a,d:s.d|dead,m:0,b:0,e:s.e.map((v,i)=>(a&bit(i))?v&~dead:0),charge:s.charge-(mutant==='early_refund'?s.w.reduce((n,w,i)=>n+((dead&bit(i))?w:0),0):0)}];
    }
  }
  for(let i=0;i<N;i++){
    const x=bit(i);
    if(s.d&x){let w=s.w.slice();w[i]=0;yield ['physical_release',{...s,d:s.d&~x,w,charge:s.charge-s.w[i]}];continue;}
    if(!(s.a&x)){
      if(s.g[i]===2)continue;
      for(const size of [1,2]){
        if(size>LIMIT-s.charge){yield ['quota_reject',s];continue;}
        let g=s.g.slice(),w=s.w.slice();g[i]++;w[i]=size;
        yield ['allocate',{...s,a:s.a|x,r:s.r|x,g,w,charge:s.charge+size,m:s.m|(s.phase?x:0),b:s.b|(s.phase?x:0)}];
      }
      continue;
    }
    if(s.phase===1&&(s.m&x)&&!(s.b&x))yield ['scan',{...s,m:s.m|s.e[i],b:s.b|x}];
    if(s.r&x)yield ['drop',{...s,r:s.r&~x}];
    if(s.p&x)yield ['unpin',{...s,p:s.p&~x}];
    if(!(reachable&x))continue;
    if(!(s.p&x))yield ['suspend',{...s,p:s.p|x,m:s.m|(s.phase?x:0)}];
    if(!(s.r&x))yield ['root',{...s,r:s.r|x,m:s.m|(s.phase?x:0)}];
    for(let j=0;j<N;j++){
      const y=bit(j),add=!(s.e[i]&y);if(add&&!(reachable&y))continue;
      const e=s.e.slice();e[i]^=y;
      yield ['store',{...s,e,m:s.m|((s.phase&&add&&(s.b&x))?y:0)}];
    }
  }
}
function explore(mutant=''){
  const q=[[init,[]]],seen=new Set([JSON.stringify(init)]);let transitions=0,rejects=0,sweeps=0,releases=0,aborts=0;
  for(let k=0;k<q.length;k++){
    const [s,trace]=q[k];
    for(const [op,t] of next(s,mutant)){
      transitions++;
      if(op==='quota_reject'){rejects++;assert.equal(t,s);}
      if(op==='abort'){aborts++;assert.equal(t.charge,s.charge);assert.equal(t.a,s.a);assert.equal(t.d,s.d);}
      if(op==='physical_release')releases++;
      if(op==='logical_sweep')sweeps++;
      if(!invariant(t)||(op==='logical_sweep'&&((live(s)&~t.a)!==0)))return {mutant,rejected:true,trace:[...trace,op]};
      const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push([t,[...trace,op]]);}
    }
  }return {mutant,rejected:false,states:seen.size,transitions,rejects,sweeps,releases,aborts};
}
const good=explore();assert.equal(good.rejected,false);assert.ok(good.rejects&&good.sweeps&&good.releases&&good.aborts);
const mutants=['omit_suspended','early_sweep','early_refund'].map(explore);for(const m of mutants)assert.equal(m.rejected,true);
console.log(JSON.stringify({status:'HOST_MODEL_ONLY',good,mutants}));
