// Bounded reference relation only; not production compiler or allocator evidence.
function verify(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const placements=["none","stack","caller","continuation","arena"];
 const choose=c=>{
  if(!c.proven||c.crossActor||c.borrow&&!c.loanValid||c.borrow&&c.suspends&&!c.pinned)return "reject";
  if(!c.captures)return "none";
  if(c.persistent)return c.borrow?"reject":"arena";
  if(c.escapes)return c.borrow?"reject":c.inline?"caller":"arena";
  if(c.suspends)return "continuation";
  return "stack";
 };
 let cases=0, admitted=0, rejected=0, killed={stackEscape:0,unfencedBorrow:0,foreignOffset:0,wrap:0,extent:0,stale:0};
 for(let mask=0;mask<1024;mask++){
  let c=Object.fromEntries(["proven","crossActor","borrow","loanValid","suspends","pinned","captures","persistent","escapes","inline"].map((k,i)=>[k,Boolean(mask&(1<<i))]));
  if(c.borrow&&!c.captures)continue;
  const p=choose(c);
  // Independent admissibility relation over placement-specific necessary conditions.
  const common=c.proven&&!c.crossActor&&(!c.borrow||c.loanValid&&(!c.suspends||c.pinned));
  const allowed=placements.filter(q=>common&&(
    q==="none"?!c.captures:
    !c.captures?false:
    q==="stack"?!c.persistent&&!c.escapes&&!c.suspends:
    q==="caller"?!c.persistent&&c.escapes&&c.inline&&!c.borrow:
    q==="continuation"?!c.persistent&&!c.escapes&&c.suspends:
    !c.borrow&&(c.persistent||c.escapes&&!c.inline)));
  assert(allowed.length<=1,"ambiguous placement");
  assert(p===(allowed[0]??"reject"),"placement mismatch");
  if(p==="reject")rejected++;else admitted++;
  if(c.escapes&&c.captures&&p!=="reject"&&"stack"!==p)killed.stackEscape++;
  if(c.borrow&&p==="reject"&&choose({...c,loanValid:true,pinned:true})!=="reject")killed.unfencedBorrow++;
  cases++;
 }
 const U=1n<<32n;
 function validate(r){
  const {offset,size,alignment,start,end,limit}=r;
  return r.actor===r.owner&&r.incarnation===r.currentIncarnation&&r.generation===r.currentGeneration&&r.live&&r.authorized&&
   limit>=0n&&limit<=U&&start>=0n&&end>start&&end<=limit&&offset>=start&&offset<U&&size>0n&&
   alignment>0n&&(alignment&(alignment-1n))===0n&&offset%alignment===0n&&offset<=end&&size<=end-offset;
 }
 const base={actor:1,owner:1,incarnation:2,currentIncarnation:2,generation:3,currentGeneration:3,live:true,authorized:true,limit:8n};
 let rangeCases=0,rangeAccepted=0;
 for(let start=0;start<8;start++)for(let end=start+1;end<=8;end++)for(let offset=0;offset<=9;offset++)for(let size=0;size<=9;size++)for(const alignment of [0,1,2,3,4,8]){
  const r={...base,start:BigInt(start),end:BigInt(end),offset:BigInt(offset),size:BigInt(size),alignment:BigInt(alignment)};
  // Explicit byte-set containment oracle (not subtraction arithmetic).
  const bytes=Array.from({length:size},(_,i)=>offset+i);
  const expected=[1,2,4,8].includes(alignment)&&offset%alignment===0&&bytes.length>0&&bytes.every(b=>b>=start&&b<end);
  assert(validate(r)===expected,"range mismatch");
  if(expected)rangeAccepted++;
  if(!expected&&validate({...r,end:r.limit}))killed.extent++;
  rangeCases++;
 }
 const edge={...base,limit:U,start:U-8n,end:U,offset:U-8n,size:8n,alignment:8n};
 assert(validate(edge),"exclusive 2^32 end");
 assert(validate({...edge,offset:U-1n,size:1n,alignment:1n}),"last byte");
 assert(!validate({...edge,offset:U,size:1n,alignment:1n}),"unrepresentable offset");
 assert(!validate({...edge,size:9n}),"end overflow");
 if(((edge.offset+9n)&(U-1n))<=edge.end&&!validate({...edge,size:9n}))killed.wrap++;
 for(const [k,v] of [["actor",2],["incarnation",1],["generation",2],["live",false],["authorized",false]]) {
  assert(!validate({...edge,[k]:v}),"authority "+k);
  if(k==="actor"&&validate({...edge,[k]:v,owner:v}))killed.foreignOffset++;
  if(k==="generation"&&validate({...edge,generation:v,currentGeneration:v})||k==="incarnation"&&validate({...edge,incarnation:v,currentIncarnation:v}))killed.stale++;
 }
 assert(!validate({...edge,limit:U+1n}),"oversized heap");
 assert(Object.values(killed).every(n=>n>0),"mutation witness missing");
 return {placementCases:cases,admitted,rejected,rangeCases,rangeAccepted,edgeChecks:10,killed};
}
console.log(JSON.stringify(verify()));
