// Source-free independent routing oracle, not compiled-guest or allocation evidence.
// The admission fence is evaluated after trusted catch decisions and cleanup acks.
// All abstract steps are serialized; only cleanup success or terminal fatal is modeled.
import assert from 'node:assert/strict';
function run(n,kind,catches,fatalAt,mutant=''){
  let phase=kind===1?'search':'cleanup',cursor=0,pending=n,caught=false,fatal=false;
  let attempts=[],acks=[],trace=[],seen=new Set();
  const route=()=>{
    if(fatal||kind>=3)return 'terminal';
    if(caught)return 'caught';
    if(kind===1&&cursor!==n)return mutant==='early'?'recover':'invalid';
    return 'recover';
  };
  while(phase==='search'){
    if(mutant==='early'&&cursor===0)return {out:route(),attempts,acks,trace};
    assert(cursor<n&&!seen.has(cursor));seen.add(cursor);
    attempts.push(cursor);trace.push('search:'+cursor);
    if((catches&(1<<cursor))!==0){caught=true;cursor++;phase='cleanup';}
    else if(++cursor===n)phase='cleanup';
  }
  if(mutant==='skip-cleanup'&&pending>0)return {out:route(),attempts,acks,trace};
  while(pending){
    const id=--pending;
    assert(!acks.includes(id));acks.push(id);trace.push('cleanup:'+id);
    if(id===fatalAt&&mutant!=='ignore-fatal')fatal=true;
  }
  const out=route();trace.push(out);
  return {out,attempts,acks,trace};
}
function oracle(n,kind,mask,fatalAt){
  const indexes=Array.from({length:n},(_,i)=>i);
  const matching=kind===1?indexes.find(i=>(mask&(1<<i))!==0):undefined;
  const attempts=kind!==1?[]:indexes.slice(0,matching===undefined?n:matching+1);
  const acks=indexes.toReversed();
  const out=fatalAt>=0||kind>=3?'terminal':matching!==undefined?'caught':'recover';
  return {out,attempts,acks,trace:[...attempts.map(i=>'search:'+i),...acks.map(i=>'cleanup:'+i),out]};
}
const killed={early:0,'skip-cleanup':0,'ignore-fatal':0};
let cases=0,counts={caught:0,recover:0,terminal:0},events=0;
for(let n=1;n<=8;n++)for(let kind=1;kind<=4;kind++)for(let mask=0;mask<(1<<n);mask++)
  for(let fatalAt=-1;fatalAt<n;fatalAt++){
    const expected=oracle(n,kind,mask,fatalAt),actual=run(n,kind,mask,fatalAt);
    assert.deepEqual(actual,expected);
    counts[actual.out]++;cases++;events+=actual.trace.length;
    for(const mutant of Object.keys(killed)){
      if(JSON.stringify(run(n,kind,mask,fatalAt,mutant))!==JSON.stringify(expected))killed[mutant]++;
    }
  }
assert.equal(cases,16384);
assert(Object.values(killed).every(n=>n>0));
console.log('CALLER_CHAIN_RECOVERY_FENCE_PASS '+JSON.stringify({cases,counts,events,killed}));
