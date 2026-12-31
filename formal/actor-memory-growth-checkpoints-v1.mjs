// MODEL_ONLY: one instance per trusted process/actor incarnation and fixed private-heap accounting domain.
// Feed only host-authorized, coherent, quiescent checkpoints after canonical stream admission.
// work is a trusted cumulative completed-work counter; null/unsupported bytes are not zero.
// Not an unboundedness proof, production runtime, or backend parity receipt.
function createGrowthMonitor(stride,minimum,windows) {
  const I64=9223372036854775807n,U64=18446744073709551615n;
  function decimal(v,max){return typeof v==="string" && v.length<=20 && /^(0|[1-9][0-9]*)$/.test(v) && BigInt(v)<=max ? BigInt(v):null;}
  const step=decimal(stride,I64), floor=decimal(minimum,I64);
  if(step===null||step===0n||floor===null||floor===0n||!Number.isSafeInteger(windows)||windows<1) throw Error("invalid growth policy");
  let lastTick=null,lastWork=null,baseline=null,streak=0;
  function reset(){baseline=null;streak=0;return "unknown";}
  return Object.freeze({observe(tick,work,bytes,quiescent){
    const t=decimal(tick,U64-1n),w=decimal(work,I64-1n);
    // Invalid/stale clocks or work never lower the independent high waters.
    if(t===null||w===null||(lastTick!==null&&t<=lastTick)||(lastWork!==null&&w<lastWork)) return reset();
    lastTick=t;lastWork=w;
    const b=decimal(bytes,I64);
    if(quiescent!==true||b===null) return reset();
    if(baseline===null){baseline={w,b};return "baseline";}
    const old=baseline;baseline={w,b};
    if(w-old.w!==step){streak=0;return "unknown";}
    if(b>=old.b&&b-old.b>=floor){if(streak<windows)streak++;}else streak=0;
    return streak===windows?"suspected_retention":"no_sustained_growth";
  }});
}

function runModel() {
  function eq(a,b){if(a!==b)throw Error(`expected ${b}, got ${a}`);}
  let traces=0,checks=0;
  const trace=[];
  function visit(){
    if(trace.length===7){
      const m=createGrowthMonitor("1","1",3);
      for(let i=0;i<7;i++){
        let expected=i===0?"baseline":"no_sustained_growth";
        if(i>=3&&trace[i]>trace[i-1]&&trace[i-1]>trace[i-2]&&trace[i-2]>trace[i-3])expected="suspected_retention";
        eq(m.observe(String(i),String(i),String(trace[i]),true),expected);checks++;
      }
      traces++;return;
    }
    for(let i=0;i<5;i++){trace.push(i);visit();trace.pop();}
  }
  visit();
  // Every invalid family breaks evidence and preserves monotonic fences.
  const faults=[
    ["2","2","0",true],["3","1","0",true],["3","3",null,true],
    ["3","3","3",false],["18446744073709551615","3","3",true],
    ["3","9223372036854775807","3",true],["3","3","9223372036854775808",true],
    ["03","3","3",true],["3","3",3,true],["3","3","-1",true]
  ];
  for(const f of faults){
    const m=createGrowthMonitor("1","1",3);
    for(let i=0;i<3;i++)m.observe(String(i),String(i),String(i),true);
    eq(m.observe(...f),"unknown");eq(m.observe("1","1","0",true),"unknown");
    eq(m.observe("4","4","4",true),"baseline");eq(m.observe("5","5","5",true),"no_sustained_growth");checks+=4;
  }
  const h=createGrowthMonitor("1","1",3);
  for(let i=0;i<4;i++)eq(h.observe(String(9007199254740992n+BigInt(i)),String(i),String(9223372036854775804n+BigInt(i)),true),i===0?"baseline":i===3?"suspected_retention":"no_sustained_growth");
  eq(h.observe("9007199254740996","4","0",true),"no_sustained_growth");checks+=5;
  const s=createGrowthMonitor("1","1",3);
  eq(s.observe("0","0","0",true),"baseline");eq(s.observe("1","2","3",true),"unknown");eq(s.observe("2","3","4",true),"no_sustained_growth");checks+=3;
  const m=createGrowthMonitor("1","1",3);
  for(let i=0;i<100000;i++){const got=m.observe(String(i),String(i),String(i%2),true);eq(got,i===0?"baseline":"no_sustained_growth");checks++;}
  // Explicit witness that a dropped evidence fence would misclassify.
  const witness=createGrowthMonitor("1","1",3);
  for(let i=0;i<3;i++)witness.observe(String(i),String(i),String(i),true);
  eq(witness.observe("3","3",null,true),"unknown");eq(witness.observe("4","4","4",true),"baseline");
  checks+=2;
  return {traces,checks,faultFamilies:faults.length,longRun:100000};
}
console.log('ACTOR_GROWTH_MODEL_PASS',JSON.stringify(runModel()));
