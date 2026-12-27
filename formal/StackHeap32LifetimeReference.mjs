// Proposed portable capability/lifetime reference; finite abstract model only.
// No guest implementation, GC, allocator reclamation, or unbounded proof is claimed.
// Heap sizes and offsets are unsigned u32; nonempty access only. Continuations
// require explicit activation identity and a live/resumed state. No cross-actor
// transfer of borrows is modeled; owned transfers need a separate contract.
function verify(){
  // Each ref is a capability, not an integer pointer. Frame IDs and allocation generations
  // are explicit. Stack storage in a parked continuation is not a live native stack slot.
  const states=["live","parked","retired"],kinds=["stack","continuation","heap"],owners=[0,1],ids=[0,1],gens=[0,1,2],offsets=[0,1,2,3,4,0x7fffffff,0x80000000,0xfffffffe,0xffffffff],sizes=[0,1,2,4,0xffffffff];
  let checks=0,allowed=0,mutants={ignoreIdentity:0,ignoreGeneration:0,ignoreOwner:0,parkedStack:0,wrapBounds:0,allowEmpty:0};
  function impl(r,a,actor,width,delta,mut=""){
    if(r.kind!==a.kind||a.state==="retired")return false;
    if(mut!=="ignoreOwner"&&(r.owner!==actor||a.owner!==actor))return false;
    if(mut!=="ignoreIdentity"&&r.id!==a.id)return false;
    if(mut!=="ignoreGeneration"&&r.gen!==a.gen)return false;
    if(a.kind==="stack"&&a.state!=="live"&&mut!=="parkedStack")return false;
    if(a.kind==="continuation"&&a.state!=="live")return false;
    if(a.kind==="heap"&&a.state!=="live")return false;
    if(width===0&&mut!=="allowEmpty")return false;
    if(mut==="wrapBounds")return ((delta+width)>>>0)<=a.size;
    return delta<=a.size&&width<=a.size-delta;
  }
  function oracle(r,a,actor,width,delta){
    const same=[r.kind,r.owner,r.id,r.gen].join(":")===[a.kind,a.owner,a.id,a.gen].join(":");
    const end=BigInt(delta)+BigInt(width);
    return same&&actor===a.owner&&a.state==="live"&&width>0&&end<=BigInt(a.size);
  }
  // Deliberately include actor, frame/arena identity, generation, lifetime, and unsigned
  // boundary mismatches, including values above signed i32 max.
  for(const kind of kinds)for(const state of states)for(const owner of owners)for(const id of ids)for(const gen of gens)for(const size of sizes){
    const a={kind,state,owner,id,gen,size};
    for(const actor of owners)for(const ro of owners)for(const ri of ids)for(const rg of gens)for(const delta of offsets)for(const width of sizes){
      const r={kind,owner:ro,id:ri,gen:rg};const want=oracle(r,a,actor,width,delta),got=impl(r,a,actor,width,delta);
      if(want!==got)throw Error("reference mismatch");checks++;if(got)allowed++;
      for(const m of Object.keys(mutants))if(impl(r,a,actor,width,delta,m)!==want)mutants[m]++;
    }
  }
  // Allocation-placement and escape decisions, independent finite scope ordering.
  let placement=0;const escapeMutants={heapBorrow:0,parkNativeFrame:0,lexicalOnly:0};
  for(const source of kinds)for(const target of kinds)for(const sameActor of [false,true])for(const sameActivation of [false,true])for(const srcDepth of [0,1,2])for(const dstDepth of [0,1,2])for(const suspended of [false,true]){
    const expected=sameActor&&(source==="heap"||(source==="continuation"&&target==="continuation"&&sameActivation)||(source==="stack"&&target==="stack"&&sameActivation&&!suspended&&dstDepth>=srcDepth));
    const actual=sameActor&&({heap:true,continuation:target==="continuation"&&sameActivation,stack:target==="stack"&&sameActivation&&!suspended&&srcDepth<=dstDepth}[source]);
    if(actual!==expected)throw Error("placement mismatch");placement++;
    if((sameActor&&(source==="stack"&&target==="heap"||actual))!==expected)escapeMutants.heapBorrow++;
    if((sameActor&&(source==="stack"&&target==="stack"&&sameActivation&&dstDepth>=srcDepth||actual))!==expected)escapeMutants.parkNativeFrame++;
    if((sameActor&&(source==="stack"&&target==="stack"&&!suspended&&dstDepth>=srcDepth||actual))!==expected)escapeMutants.lexicalOnly++;
  }
  if([...Object.values(mutants),...Object.values(escapeMutants)].some(n=>n===0))throw Error("undetected mutant");
  return {checks,allowed,placement,mutants,escapeMutants};
}
console.log(JSON.stringify(verify()));
