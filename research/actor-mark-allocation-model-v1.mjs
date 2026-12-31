// Exhaustive three-slot model: allocation and mutation during one marking epoch.
import assert from 'node:assert/strict';
const N=3, ALL=(1<<N)-1, bit=i=>1<<i;
function reach(s){let r=s.r;for(;;){let n=r;for(let i=0;i<N;i++)if(r&bit(i))n|=s.e[i];if(n===r)return r;r=n;}}
function safe(s){return !(s.r&~s.m)&&!(s.m&~s.a)&&!(s.b&~s.m)&&s.e.every((e,i)=>!(e&~s.a)&&((s.a&bit(i))||e===0)&&(!(s.b&bit(i))||!(e&~s.m)));}
function* step(s,mutant){
  const live=reach(s);
  for(let i=0;i<N;i++){
    const x=bit(i);
    if(!(s.a&x)){
      // Zeroed allocation published as a new root, black for current epoch.
      yield ['allocate',{...s,a:s.a|x,r:s.r|x,m:s.m|(mutant==='white_alloc'?0:x),b:s.b|(mutant==='white_alloc'?0:x)}];
      continue;
    }
    if((s.m&x)&&!(s.b&x))yield ['scan',{...s,m:s.m|s.e[i],b:s.b|x}];
    if(s.r&x)yield ['drop',{...s,r:s.r&~x}];
    else if(live&x)yield ['root',{...s,r:s.r|x,m:s.m|x}];
    if(!(live&x))continue;
    for(let j=0;j<N;j++){
      const y=bit(j),add=!(s.e[i]&y);
      if(add&&!(live&y))continue;
      const e=s.e.slice();e[i]^=y;
      yield ['store',{...s,e,m:s.m|((add&&(s.b&x)&&mutant!=='omit_barrier')?y:0)}];
    }
  }
}
function explore(mutant=''){
  const q=[],seen=new Set();let transitions=0,terminal=0;
  const put=(s,trace)=>{const k=JSON.stringify(s);if(!seen.has(k)){seen.add(k);q.push([s,trace]);}};
  for(let a=0;a<=ALL;a++)for(let r=0;r<=ALL;r++)for(let e0=0;e0<=ALL;e0++)for(let e1=0;e1<=ALL;e1++)for(let e2=0;e2<=ALL;e2++){
    if((r&~a)||(e0&~a)||(e1&~a)||(e2&~a)||(!(a&1)&&e0)||(!(a&2)&&e1)||(!(a&4)&&e2))continue;
    put({a,r,e:[e0,e1,e2],m:r,b:0},[]);
  }
  for(let i=0;i<q.length;i++){
    const [s,trace]=q[i];if(!safe(s))return {mutant,rejected:true,trace};
    if(s.b===s.m){terminal++;assert.equal(reach(s)&~s.m,0);}
    for(const [op,t] of step(s,mutant)){transitions++;put(t,[...trace,op]);}
  }
  return {mutant,rejected:false,states:seen.size,transitions,terminal};
}
const good=explore();assert.equal(good.rejected,false);assert.ok(good.terminal);
const bad=explore('white_alloc');assert.equal(bad.rejected,true);
const edge=explore('omit_barrier');assert.equal(edge.rejected,true);
console.log(JSON.stringify({status:'HOST_MODEL_ONLY',good,bad,edge}));
