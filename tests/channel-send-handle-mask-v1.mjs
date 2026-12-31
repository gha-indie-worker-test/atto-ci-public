// Full-width per-lane bitfield reference, not a guest execution receipt.
function fullWidthHandleLedgerV1() {
  // Exhaust each 8-bit lane; peer lanes are boundary representatives.
  // Algebraic separation is checked by masks; not a full 32-bit product,
  // CAS interleaving, weak-memory, allocation or compiler proof.
  const byte=255n, phase=3n<<62n, live=2n<<62n, destroying=3n<<62n;
  const generation=17n<<32n;
  const laneMask=shift=>byte<<BigInt(shift);
  const bits=(w,shift)=>Number((w>>BigInt(shift))&byte);
  const lowMask=(1n<<32n)-1n;
  const fail=m=>{throw Error(m)};
  for(const shift of [0,8,16,24]){
    const m=laneMask(shift);
    for(const other of [0,8,16,24])if(shift!==other&&(m&laneMask(other)))fail("overlapping lanes");
    if(m&(phase|generation))fail("metadata overlap");
  }
  function check(fault=""){
    let combinations=0,mints=0,releases=0,finalClaims=0,deniedMints=0;
    for(let issued=0;issued<256;issued++)for(let active=0;active<256;active++){
      if(active&~issued)continue;
      combinations++;
      for(const shift of [0,16])for(const [peerActive,peerIssued] of [[0,0],[1,1],[255,255],[0,255]]){
        const peer=16-shift;
        const w=live|generation|(BigInt(active)<<BigInt(shift))|(BigInt(issued)<<BigInt(shift+8))|(BigInt(peerActive)<<BigInt(peer))|(BigInt(peerIssued)<<BigInt(peer+8));
        if(!bits(w,0)&&!bits(w,16))continue; // LIVE requires at least one owner or lease
        const ownMask=laneMask(shift)|laneMask(shift+8);
        const free=(~(fault==="reuse_issued"?active:issued))&255;
        if(bits(w,0)&&free){
          const id=free&-free;
          const next=w|(BigInt(id)<<BigInt(shift))|(BigInt(id)<<BigInt(shift+8));
          const expected=Array.from({length:8},(_,i)=>1<<i).find(x=>!(issued&x));
          if(id!==expected||(next&~ownMask)!==(w&~ownMask)||bits(next,shift)!==(active|id)||bits(next,shift+8)!==(issued|id))return {violation:true,fault,shift,active,issued,operation:"mint"};
          mints++;
        }else deniedMints++;
        for(let id=1;id<=128;id*=2){
          if(!(active&id))continue;
          let next=w&~(BigInt(id)<<BigInt(fault==="wrong_lane"?peer:shift));
          const last=fault==="premature_last"?!bits(next,shift):!bits(next,0)&&!bits(next,16);
          if(last)next=generation|destroying;
          const expectedLast=(active^id)===0&&peerActive===0;
          if(last!==expectedLast)return {violation:true,fault,shift,active,issued,peerActive,operation:"last"};
          if(last){
            if((next&phase)!==destroying||(next&lowMask)!==0n||(next&~(phase|lowMask))!==generation)return {violation:true,fault,operation:"claim"};
            finalClaims++;
          }else if((next&~laneMask(shift))!==(w&~laneMask(shift))||bits(next,shift)!==(active^id))return {violation:true,fault,shift,active,issued,operation:"release"};
          releases++;
        }
      }
    }
    return {violation:false,combinations,mints,releases,finalClaims,deniedMints};
  }
  const normal=check();if(normal.violation)fail(JSON.stringify(normal));
  const faults=["reuse_issued","wrong_lane","premature_last"].map(check);
  if(faults.some(x=>!x.violation))fail("missed fault");
  return {normal,faults,scope:"all 3^8 valid active/issued mask pairs per lane; four peer boundary representatives, not full cross-product or C++ memory-model proof"};
}
console.log(JSON.stringify(fullWidthHandleLedgerV1(),null,2));
