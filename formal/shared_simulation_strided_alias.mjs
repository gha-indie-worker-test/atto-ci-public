// Bounded 8-byte model, conservative same-stride disjointness; not compiler or physical alias proof.
function verifyStridedRegions() {
  // Bounded semantic oracle; identical allocation identity must mean identical
  // backing storage. Physical provenance and revocation are separate contracts.
  const regions=[];
  for(let offset=0;offset<8;offset++)for(let width=1;width<=4;width++)
    for(let stride=width;stride<=8;stride++)for(let count=1;count<=8;count++){
      const hi=offset+(count-1)*stride+width;
      if(hi>8)continue;
      let mask=0;
      for(let i=0;i<count;i++)for(let j=0;j<width;j++)mask|=1<<(offset+i*stride+j);
      regions.push({offset,width,stride,count,hi,mask});
    }
  let pairs=0,accepted=0,conservative=0,exact=0,fast=0;
  // Optional same-stride fast path. Treat each byte interval as a periodic
  // residue set. Nonintersecting residue sets imply no byte intersection.
  function residues(r) {
    let mask=0;
    for(let j=0;j<r.width;j++)mask|=1<<((r.offset+j)%r.stride);
    return mask;
  }
  function disjoint(a,b){
    if(a.hi<=b.offset||b.hi<=a.offset)return true;
    return a.stride===b.stride&&(residues(a)&residues(b))===0;
  }
  let witness=null;
  for(const a of regions)for(const b of regions){
    pairs++;
    const truth=(a.mask&b.mask)===0;
    const envelope=a.hi<=b.offset||b.hi<=a.offset;
    const decision=disjoint(a,b);
    if(truth)exact++;
    if(decision&&!truth)throw Error("unsound admission");
    if(decision)accepted++;
    if(truth&&!decision)conservative++;
    if(decision&&!envelope){fast++;witness??={a,b};}
  }
  // Odd/even interleaved writes are safely distinct despite shared envelopes.
  if(!witness||fast===0||accepted+conservative!==exact)throw Error("nonvacuity");
  // Mutant: treating different start offsets alone as disjoint is unsound.
  let mutant=null;
  for(const a of regions)for(const b of regions)
    if(a.offset!==b.offset&&(a.mask&b.mask)!==0)mutant??={a,b};
  if(!mutant)throw Error("mutant survived");
  return {regions:regions.length,pairs,exactDisjoint:exact,accepted,conservative,additionalSameStride:fast,witness,mutant};
}
console.log(JSON.stringify(verifyStridedRegions()));
