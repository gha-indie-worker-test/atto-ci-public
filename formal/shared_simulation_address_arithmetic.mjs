// Exact-arithmetic bounded reference; excludes empty regions and unrepresentable one-past endpoints.
function verifyAddressArithmetic(){
  function admit(base,capacity,offset,count,stride,width,max){
    if([base,capacity,offset,count,stride,width].some(v=>typeof v!=="bigint"||v<0n||v>max))return null;
    if(capacity>max-base||offset>capacity||width===0n||stride<width||count===0n)return null;
    const remaining=capacity-offset;
    if(width>remaining)return null;
    if(count-1n>(remaining-width)/stride)return null;
    return {lo:base+offset,hi:base+offset+(count-1n)*stride+width};
  }
  function oracle(base,capacity,offset,count,stride,width,max){
    if(base+capacity>max||offset>capacity||width===0n||stride<width||count===0n)return null;
    const lo=base+offset, hi=lo+(count-1n)*stride+width;
    return hi<=base+capacity?{lo,hi}:null;
  }
  const max=15n;let checked=0,accepted=0,rejected=0;
  // Exhaust all 4-bit parameter tuples; use exact arithmetic in the oracle.
  for(let b=0n;b<=max;b++)for(let c=0n;c<=max;c++)
  for(let o=0n;o<=max;o++)for(let n=0n;n<=max;n++)
  for(let s=0n;s<=max;s++)for(let w=0n;w<=max;w++){
    const a=admit(b,c,o,n,s,w,max),e=oracle(b,c,o,n,s,w,max);checked++;
    if(a===null?e!==null:e===null||a.lo!==e.lo||a.hi!==e.hi)throw Error("mismatch");
    if(a)accepted++;else rejected++;
  }
  const u=(1n<<64n)-1n;
  const boundaries=[
    [u-8n,8n,0n,2n,4n,4n,true],
    [u-8n,9n,0n,2n,4n,4n,false],
    [0n,u,0n,u,2n,1n,false],
    [0n,u,u-1n,1n,1n,1n,true],
    [0n,u,u,1n,1n,1n,false],
    [0n,u,0n,1n,0n,0n,false],
    [0n,u,0n,2n,1n,2n,false],
    [0n,u,0n,0n,1n,1n,false],
    [0n,u,0n,u,1n,1n,true],
    [0n,u,0n,1n,1n,-1n,false]
  ];
  for(const [b,c,o,n,s,w,expected] of boundaries)if(Boolean(admit(b,c,o,n,s,w,u))!==expected)throw Error("boundary mismatch");
  return {checked,accepted,rejected,u64BoundaryCases:boundaries.length};
}
console.log(JSON.stringify(verifyAddressArithmetic()));
