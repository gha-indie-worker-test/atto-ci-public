// Abstract scalar frame model, not compiler or ABI execution.
function packFrame(kinds,scratch,cap) {
 if(!Array.isArray(kinds)||kinds.length>128||typeof scratch!=="boolean"||!Number.isInteger(cap)||cap<0||cap>0xffffffff)throw Error("E_LIMIT");
 let cursor=0; const slots=[]; const align=(n,a)=>Math.ceil(n/a)*a;
 for(let id=0;id<kinds.length;id++){const kind=kinds[id];if(!["bool","i64","f64"].includes(kind))throw Error("E_TYPE");const w=kind==="bool"?1:8,offset=align(cursor,w);cursor=offset+w;slots.push({id,kind,offset});}
 const scratch_offset=scratch?align(cursor,8):null;if(scratch)cursor=scratch_offset+8;
 const size=align(cursor,16);return size<=cap?{slots,scratch_offset,size}:null;
}
function verifyFrame(kinds,scratch,cap,f){
 if(!Array.isArray(kinds)||kinds.length>128||typeof scratch!=="boolean"||!Number.isInteger(cap)||cap<0||cap>0xffffffff||!f||!Array.isArray(f.slots)||f.slots.length!==kinds.length||!Number.isInteger(f.size)||f.size<0||f.size>cap||f.size%16!==0||(f.scratch_offset!==null)!==scratch)return false;
 // Candidate bounded profile: maximum size <=1040 for canonical pack; checker
 // admits safe gaps, using at most 1032 occupied bytes rather than frame-sized memory.
 const occupied=new Set();let used=0;
 const reserve=(offset,w)=>{if(!Number.isInteger(offset)||offset<0||offset%w!==0||offset+w>f.size||offset+w>0xffffffff)return false;for(let j=offset;j<offset+w;j++){if(occupied.has(j))return false;occupied.add(j);}used=Math.max(used,offset+w);return true;};
 for(let i=0;i<kinds.length;i++){const s=f.slots[i],k=kinds[i];if(!s||s.id!==i||s.kind!==k||!["bool","i64","f64"].includes(k)||!reserve(s.offset,k==="bool"?1:8))return false;}
 if(scratch&&!reserve(f.scratch_offset,8))return false;
 return f.size-used<16;
}
function runFrameCensus(){
 let sequences=0,configurations=0,accepted=0,rejected=0,mutants=0;
 for(let n=0;n<=7;n++)for(let c=0;c<3**n;c++){let code=c;const kinds=[];for(let i=0;i<n;i++){kinds.push(["bool","i64","f64"][code%3]);code=Math.floor(code/3);}sequences++;
 for(const scratch of [false,true]){
  // Independent byte scan: find the first aligned free interval after cursor.
  let cursor=0;const offsets=[];for(const k of kinds){const w=k==="bool"?1:8;while(cursor%w)cursor++;offsets.push(cursor);cursor+=w;}let s=null;if(scratch){while(cursor%8)cursor++;s=cursor;cursor+=8;}while(cursor%16)cursor++;
  const caps=[0,Math.max(0,cursor-1),cursor,Math.min(0xffffffff,cursor+1)];
  for(const cap of caps){configurations++;const f=packFrame(kinds,scratch,cap);if((f!==null)!==(cursor<=cap))throw Error("admission mismatch");if(!f){rejected++;continue;}accepted++;if(f.size!==cursor||f.scratch_offset!==s||f.slots.some((x,i)=>x.offset!==offsets[i])||!verifyFrame(kinds,scratch,cap,f))throw Error("layout mismatch");
   const bad={...f,size:f.size+16};if(verifyFrame(kinds,scratch,0xffffffff,bad))throw Error("padding mutation");mutants++;
   if(f.slots.length){const slots=f.slots.map(x=>({...x}));slots[0].offset=0xffffffff;if(verifyFrame(kinds,scratch,0xffffffff,{...f,slots}))throw Error("overflow mutation");mutants++;}
   if(f.slots.length>1){const slots=f.slots.map(x=>({...x}));slots[1].offset=slots[0].offset;if(verifyFrame(kinds,scratch,cap,{...f,slots}))throw Error("overlap mutation");mutants++;}
   if(scratch){if(verifyFrame(kinds,scratch,cap,{...f,scratch_offset:null}))throw Error("scratch mutation");mutants++;}
  }
 }}
 const max=packFrame(Array(128).fill("i64"),true,1040);if(!max||max.size!==1040||!verifyFrame(Array(128).fill("i64"),true,1040,max)||packFrame(Array(128).fill("i64"),true,1039)!==null)throw Error("maximum frame mismatch");
 return {sequences,configurations,accepted,rejected,mutants,maxFrame:max.size};
}
const result=runFrameCensus();
if(JSON.stringify(result)!=="{\"sequences\":3280,\"configurations\":26240,\"accepted\":13122,\"rejected\":13118,\"mutants\":45902,\"maxFrame\":1040}")throw Error('census mismatch');
console.log(JSON.stringify(result));
