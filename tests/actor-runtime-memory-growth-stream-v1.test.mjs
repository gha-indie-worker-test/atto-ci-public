import { createActorMemoryGrowthStream } from '../src/actor-runtime-memory-growth-stream-v1.mjs';
import { MEMORY_METRICS } from '../src/actor-runtime-memory-observation.mjs';
function tests(createActorMemoryGrowthStream,MEMORY_METRICS){
  const p={processId:"p",processGeneration:"550e8400-e29b-41d4-a716-446655440000"},a={actorId:"a",actorGeneration:"1"};
  const make=()=>createActorMemoryGrowthStream(p,a,{stride:"1",minimumBytes:"1",windows:2});
  const record=(t,b,kind=0)=>({process:{process_id:"p",process_generation:kind===1?"550e8400-e29b-41d4-a716-446655440001":p.processGeneration},actor:{actor_id:"a",actor_generation:kind===2?"2":"1"},sampled_at_monotonic_ns:String(t),metrics:Object.fromEntries(MEMORY_METRICS.map(k=>[k,k==="private_heap_used_bytes"&&b!==null?{state:"supported",value:String(b)}:k==="private_heap_limit_bytes"&&b!==null?{state:"supported",value:"9223372036854775807"}:{state:"unsupported"}])),attribution:{disjoint:false,categories:[]}});
  let checks=0;
  const eq=(x,y)=>{if(x!==y)throw Error(`expected ${y}, got ${x}`);checks++;};
  const deny=(m,fn)=>{const prior=m.latest,status=m.status;let threw=false;try{fn();}catch{threw=true;}eq(threw,true);eq(m.latest,prior);eq(m.status,status);};
  // Exhaustive mixed accepted/rejected traces against independent oracle.
  const events=["up","flat","down","unsupported","busy","gap","stale","foreign","wrongActor","regress"];
  let histories=0;
  for(const e0 of events)for(const e1 of events)for(const e2 of events)for(const e3 of events) {
    const m=make();let t=0,w=0,b=4,prev=null,k=0,status="unknown";
    eq(m.observe(record(t,b),String(w),true),"baseline");prev=b;
    for(const e of [e0,e1,e2,e3]){
      if(e==="stale"){deny(m,()=>m.observe(record(t,0),String(w+1),true));continue;}
      if(e==="foreign"||e==="wrongActor"){deny(m,()=>m.observe(record(t+1,0,e==="foreign"?1:2),String(w+1),true));continue;}
      if(e==="regress"){deny(m,()=>m.observe(record(t+1,0),"-1",true));continue;}
      t++;w+=e==="gap"?2:1;const old=b;b+=e==="up"?1:e==="down"?-1:0;
      if(e==="unsupported"||e==="busy"){prev=null;k=0;status="unknown";}
      else if(prev===null){prev=b;k=0;status="baseline";}
      else if(e==="gap"){prev=b;k=0;status="unknown";}
      else {k=b>prev?Math.min(2,k+1):0;prev=b;status=k===2?"suspected_retention":"no_sustained_growth";}
      eq(m.observe(record(t,e==="unsupported"?null:b),String(w),e!=="busy"),status);
      eq(m.status,status);
    }histories++;
  }
  const m=make();m.observe(record(0,0),"0",true);m.observe(record(1,1),"1",true);eq(m.observe(record(2,2),"2",true),"suspected_retention");
  for(const w of ["01","1\n","9223372036854775808","1",null,2])deny(m,()=>m.observe(record(3,3),w,true));
  const proxy=new Proxy(record(3,3),{ownKeys(){m.observe(record(4,4),"4",true);return [];}});
  deny(m,()=>m.observe(proxy,"3",true));eq(m.observe(record(3,3),"3",true),"suspected_retention");
  eq(m.observe(record(4,4),"9223372036854775807",true),"unknown");deny(m,()=>m.observe(record(5,5),"4",true));
  const h=make();h.observe(record("18446744073709551614",0),"0",true);eq(h.observe(record("18446744073709551615",1),"1",true),"unknown");deny(h,()=>h.observe(record("0",2),"2",true));
  return {histories,checks};
}
console.log('ACTOR_GROWTH_STREAM_PASS',JSON.stringify(tests(createActorMemoryGrowthStream,MEMORY_METRICS)));
