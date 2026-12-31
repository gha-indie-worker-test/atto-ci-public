// Host-only finite model of two fixed pools, two slots each, generations 1..2.
import assert from 'node:assert/strict';
const MAX=2, N=4;
const initial=Array.from({length:N},()=>({g:0,live:false}));
const key=JSON.stringify;
function next(s, op, mutant=''){
  const t=s.map(c=>({...c}));const c=t[op.slot];
  if(op.kind==='allocate'){
    if(c.live||c.g===MAX)return null;
    c.g++;c.live=true;return t;
  }
  const correctPool=op.pool===Math.floor(op.slot/2);
  if(!c.live||(!correctPool&&mutant!=='foreign')||(op.g!==c.g&&mutant!=='stale'))return null;
  c.live=false;if(mutant==='wrap'&&c.g===MAX)c.g=0;return t;
}
const ops=[];
for(let slot=0;slot<N;slot++){
  ops.push({kind:'allocate',slot});
  for(let pool=0;pool<2;pool++)for(let g=1;g<=MAX;g++)ops.push({kind:'release',slot,pool,g});
}
function check(s,t,op){
  const c=s[op.slot];const eligible=op.kind==='allocate'?(!c.live&&c.g<MAX):(c.live&&op.g===c.g&&op.pool===Math.floor(op.slot/2));
  assert.equal(t!==null,eligible);
  if(!t)return;
  for(let i=0;i<N;i++){
    if(i!==op.slot){assert.deepEqual(t[i],s[i]);continue;}
    assert.equal(t[i].g,c.g+(op.kind==='allocate'?1:0));
    assert.equal(t[i].live,op.kind==='allocate');
  }
  for(let p=0;p<2;p++){
    const cells=t.slice(2*p,2*p+2);
    const live=cells.filter(c=>c.live).length;
    const free=cells.filter(c=>!c.live&&c.g<MAX).length;
    const retired=cells.filter(c=>!c.live&&c.g===MAX).length;
    assert.equal(live+free+retired,2);
  }
}
const q=[initial],seen=new Set([key(initial)]);let decisions=0,accepted=0;
for(let i=0;i<q.length;i++)for(const op of ops){
  const s=q[i],t=next(s,op);check(s,t,op);decisions++;
  if(t){accepted++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);}}
}
const witnesses={};
for(const m of ['foreign','stale','wrap']){
  let n=0;for(const s of q)for(const op of ops){try{check(s,next(s,op,m),op);}catch{n++;}}
  assert.ok(n>0);witnesses[m]=n;
}
assert.equal(q.length,625);
console.log(JSON.stringify({status:'HOST_MODEL_ONLY',states:q.length,decisions,accepted,witnesses}));
