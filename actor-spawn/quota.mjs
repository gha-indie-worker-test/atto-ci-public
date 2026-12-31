// node quota.mjs /absolute/path/to/atto-runtime.wasm > wasm.log
// g++ -std=c++20 -pthread -I/path/to/atto-source.forge quota.cpp -o quota
// ./quota > forge.log && cmp forge.log wasm.log
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {ActorSpawnQuotaGate}=await import(pathToFileURL(resolve(process.argv[2],'src/actor-spawn-quota-gate.mjs')));
const cost=[1n,2n,3n,4n];
for(let word=0;word<4096;word++){
  const g=new ActorSpawnQuotaGate(cost,1,1);
  const p=g.reserve(cost);
  assert.equal(g.completeInit(g.beginInit(p),true),true);
  let lease, retired=false, live=false, released=false;
  for(let k=0;k<6;k++){
    const op=(word>>(2*k))&3;
    const expected=op===1 && !lease ? 'none' :
      released ? 'E_SPAWN_STALE_PERMIT' :
      op===0 && retired ? 'closed' :
      op===0 && live ? 'E_SPAWN_FULL' :
      op===1 && !live ? 'E_SPAWN_STALE_PERMIT' :
      op===3 && !retired ? 'E_SPAWN_NOT_RETIRED' :
      op===3 && live ? 'E_SPAWN_IN_FLIGHT' : 'ok';
    let result='ok';
    try {
      switch(op){
        case 0: {
          const next=g.tryEnterReceive(p);
          if(next) lease=next; else result='closed';
          break;
        }
        case 1: if(lease) g.finishReceive(lease); else result='none'; break;
        case 2: g.retire(p); break;
        case 3: g.releaseAfterQuiescence(p); break;
      }
    } catch(e){ result=e.message; }
    assert.equal(result,expected,JSON.stringify({word,k}));
    if(expected==='ok'){
      if(op===0 || op===1) live=op===0;
      if(op===2) retired=true;
      if(op===3) released=true;
    }
    assert.deepEqual(g.usage,released?[0n,0n,0n,0n]:cost);
    console.log([result,...g.usage].join(','));
  }
}
