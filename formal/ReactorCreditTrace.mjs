// Candidate RML-02/RML-03/RML-05 trace checker. Input must be a complete, ordered, post-linearization trace from one admission domain. This checks observations, not their authenticity or implementation completeness.
export function checkTrace(input) {
  const fail=(reason,index)=>({status:"invalid",reason,index});
  const integer=x=>Number.isSafeInteger(x)&&x>=0;
  const keys=(v,k)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===k;
  if(!keys(input,"byteLimit,events,itemLimit")||!integer(input.itemLimit)||input.itemLimit<1||input.itemLimit>4096||!integer(input.byteLimit)||input.byteLimit<1||!Array.isArray(input.events)||input.events.length>65536)return fail("shape",-1);
  const active=new Map(),retired=new Set();let bytes=0,peakBytes=0,peakItems=0,rejected=0,terminal=0;
  for(let i=0;i<input.events.length;i++){
    const e=input.events[i];
    if(!keys(e,"action,bytes,generation,id,seq")||e.seq!==i||typeof e.id!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(e.id)||!integer(e.generation)||!integer(e.bytes))return fail("event shape",i);
    const key=e.id+":"+e.generation,entry=active.get(key);
    switch(e.action){
      case "admit":
      case "reject":{
        if(entry||retired.has(key))return fail("identity or size",i);
        const fits=active.size<input.itemLimit&&e.bytes<=input.byteLimit-bytes;
        if(e.action==="reject"){if(fits)return fail("spurious capacity reject",i);rejected++;break}
        if(!fits)return fail("capacity exceeded",i);
        active.set(key,{bytes:e.bytes,terminal:false});bytes+=e.bytes;peakBytes=Math.max(peakBytes,bytes);peakItems=Math.max(peakItems,active.size);break;
      }
      case "cancel":case "complete":case "fail":
        if(!entry||entry.terminal||e.bytes!==entry.bytes)return fail("terminal identity/duplicate",i);
        entry.terminal=true;terminal++;break;
      case "retire":
        if(!entry||!entry.terminal||e.bytes!==entry.bytes)return fail("premature or foreign retirement",i);
        active.delete(key);retired.add(key);bytes-=entry.bytes;break;
      default:return fail("unknown event",i);
    }
  }
  if(active.size||bytes)return fail("not drained",input.events.length);
  if(terminal===0)return fail("empty coverage",input.events.length);
  return {status:"valid",peakBytes,peakItems,rejected,terminal};
}
