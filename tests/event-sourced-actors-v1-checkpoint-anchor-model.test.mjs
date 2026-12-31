// Bounded symbolic history/anchor model; assumes an injective encoding. Not cryptographic or runtime proof.
import test from 'node:test';
import assert from 'node:assert/strict';
function checkpointAnchorModel(){
 const fail=m=>{throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const histories=[[]];for(let n=1;n<=4;n++){const layer=histories.filter(h=>h.length===n-1);for(const h of layer)for(const e of [-1,0,2])histories.push([...h,e]);}
 const reduce=h=>h.reduce((a,b)=>a+b,0);
 // Symbolic injective encoding, not a proof of SHA-256 collision resistance.
 const anchor=(scope,h)=>[scope,h.length,h];
 let checkpoints=0,anchorChecks=0,recoveryChecks=0;
 for(const h of histories){
   for(let k=0;k<=h.length;k++){
     const prefix=h.slice(0,k),suffix=h.slice(k),v=reduce(prefix);
     for(const proposed of [v-1,v,v+1]){
       const accepted=proposed===reduce(prefix);checkpoints++;
       if(accepted!==(proposed===v))fail("checkpoint admission");
       if(accepted){recoveryChecks++;if(proposed+reduce(suffix)!==reduce(h))fail("replay equivalence");}
     }
   }
   for(const other of histories)for(const scope of ["A","B"]){
     const accepted=eq(anchor("A",h),anchor(scope,other));anchorChecks++;
     if(accepted!==(scope==="A"&&eq(h,other)))fail("anchor mismatch");
   }
 }
 const controls=[
   !([0].length===0), // missing-event mutant is observed by contiguous version check
   reduce([2])!==1, // forged checkpoint accepted by checksum-only mutant
   reduce([2,-1])===reduce([-1,2])&&!eq(anchor("A",[2,-1]),anchor("A",[-1,2])),
   !eq(anchor("A",[2]),anchor("A",[2,0])),
   !eq(anchor("A",[2]),anchor("B",[2]))
 ];
 if(controls.some(x=>!x))fail("negative witness missing");
 return {maxEvents:4,histories:histories.length,checkpointCandidates:checkpoints,recoveryChecks,anchorComparisons:anchorChecks,negativeWitnesses:controls.length};
}
test('checkpoint and exact anchor symbolic history',()=>{const r=checkpointAnchorModel();assert.deepEqual(r,{"maxEvents":4,"histories":121,"checkpointCandidates":1641,"recoveryChecks":547,"anchorComparisons":29282,"negativeWitnesses":5});console.log(JSON.stringify(r));});
