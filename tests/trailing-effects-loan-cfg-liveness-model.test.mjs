// Finite abstraction of backward may-liveness for one already-issued loan.
// Node op: 0=no-op, 1=use, 2=kill (old loan ends), 3=suspension boundary.
// Every directed normal CFG (including loops) over 3 nodes, plus zero or one
// exceptional/cleanup edge. Query future uses before kill from suspension successors.
// This is NOT a proof of source borrow checking, loan issuance/aliasing, guard
// release, cancellation fencing or general runtime liveness.
import test from 'node:test';
import assert from 'node:assert/strict';
function solve(edges,ops,drop=-1,mutant="none") {
  const masks=[0,0,0];for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(edges&(1<<(i*3+j)))masks[i]|=1<<j;
  if(drop>=0 && mutant!=="drop-cleanup")masks[Math.floor(drop/3)]|=1<<(drop%3);
  let live=0,changed=true,rounds=0;
  while(changed){changed=false;rounds++;for(let i=0;i<3;i++){
    const x=ops[i],needed=x===1||(x!==2||mutant==="ignore-kill")&&Boolean(masks[i]&live);
    if(needed&&!(live&(1<<i))){live|=1<<i;changed=true;}
  }if(mutant==="one-pass")break;}
  return {live,after:masks.map(m=>Boolean(m&live)),rounds};
}
function oracle(edges,ops,cleanup,start){
  let pending=[start],seen=0;
  while(pending.length){let i=pending.pop();if(seen&(1<<i))continue;seen|=1<<i;
    if(ops[i]===1)return true;if(ops[i]===2)continue;
    for(let j=0;j<3;j++)if((edges&(1<<(i*3+j)))||cleanup===i*3+j)pending.push(j);
  }return false;
}
function verify(){
 let worlds=0,entryChecks=0,suspendChecks=0,liveSuspensions=0,deadSuspensions=0;
 for(let e=0;e<512;e++)for(let cleanup=-1;cleanup<9;cleanup++)for(let assignment=0;assignment<64;assignment++){
  const ops=[assignment&3,(assignment>>2)&3,(assignment>>4)&3],actual=solve(e,ops,cleanup);worlds++;
  for(let i=0;i<3;i++){const expected=oracle(e,ops,cleanup,i);
    if(Boolean(actual.live&(1<<i))!==expected)throw Error("entry mismatch");entryChecks++;
    if(ops[i]!==3)continue;let after=false;
    for(let j=0;j<3;j++)if((e&(1<<(i*3+j)))||cleanup===i*3+j)after ||= oracle(e,ops,cleanup,j);
    if(actual.after[i]!==after)throw Error("suspend mismatch");suspendChecks++;if(after)liveSuspensions++;else deadSuspensions++;
  }
 }
 const negatives=[
  ["drop-cleanup",0,[3,1,0],1,0],
  ["ignore-kill", (1<<1)|(1<<5),[3,2,1],-1,0],
  ["one-pass",(1<<1)|(1<<5),[3,0,1],-1,0]
 ];
 for(const [mutant,e,ops,cleanup,i] of negatives){
   if(solve(e,ops,cleanup).after[i]===solve(e,ops,cleanup,mutant).after[i])throw Error("mutant survived "+mutant);
 }
 return {worlds,entryChecks,suspendChecks,liveSuspensions,deadSuspensions,mutants:negatives.length};
}
test('three-node backward loan liveness agrees with independent path oracle',()=>{
 const r=verify();
 assert.equal(r.worlds,327680);
 assert.equal(r.entryChecks,983040);
 assert.equal(r.suspendChecks,245760);
 assert.ok(r.liveSuspensions>0 && r.deadSuspensions>0);
 assert.equal(r.mutants,3);
});
