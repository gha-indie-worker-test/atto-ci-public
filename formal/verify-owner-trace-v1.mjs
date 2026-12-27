// Canonical observable completion trace v1: little-endian u64 FNV-1a.
// Serialized reference; checksum is a regression fingerprint, not a cryptographic proof.
const MASK=(1n<<64n)-1n;
function trace(mode){
 let digest=14695981039346656037n,decisions=0;
 const mix=v=>{v=BigInt(v);for(let i=0n;i<8n;i++)digest=((digest^((v>>(i*8n))&255n))*1099511628211n)&MASK;};
 for(const cap of [1,2,4,8])for(const seed of [0n,(1n<<63n)-2n,MASK-3n,MASK])for(let trial=0;trial<8;trial++){
  let rng=(0x9e3779b9^cap^Math.imul(trial,0x45d9f3b))>>>0;
  const random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return rng>>>0;};
  let stamp=cap,sealed=false;
  const cells=Array.from({length:cap},(_,i)=>({phase:0,g:seed,stamp:cap-i,id:-1,value:0n})),ready=[];
  let tickets=0;
  for(let step=0;step<512;step++){
   if(step===480)sealed=true;
   const op=random()%7,id=tickets?random()%tickets:0,value=(BigInt(random())<<32n)|BigInt(random());
   mix(op);mix(id);mix(value);
   if(op<2){
    const s=sealed&&mode!=="late-admit"?undefined:cells.filter(s=>s.phase===0&&(s.g!==MASK||mode==="wrap")).sort((a,b)=>b.stamp-a.stamp)[0];
    mix(s?1:0);
    if(s){s.phase=1;s.g=(s.g+1n)&MASK;s.id=tickets;}
    tickets++;
   }else if(op===2||op===3){
    const s=cells.find(s=>s.phase===1&&s.id===id);mix(s?1:0);
    if(s){if(op===2){s.phase=2;s.value=value;ready.push(s);}else{s.phase=0;s.stamp=++stamp;}}
   }else{
    const s=mode==="lifo"?ready.pop():ready.shift();
    mix(s?1:sealed&&cells.every(s=>s.phase===0)?2:0);mix(s?s.value:0n);
    if(s){s.phase=0;s.stamp=++stamp;}
   }
   decisions++;
  }
 }
 return {mode,decisions,digest:digest.toString(16).padStart(16,"0")};
}
const expected="58e4eb32c7fc0937";
const results=["correct","late-admit","wrap","lifo"].map(trace);
if(results.some(r=>r.decisions!==65536)||results[0].digest!==expected||results.slice(1).some(r=>r.digest===expected))throw Error("canonical trace regression");
console.log(JSON.stringify(results));
console.log("ATTO_OWNER_TRACE_V1_PASS decisions=65536 digest="+expected+" mutants=3");
