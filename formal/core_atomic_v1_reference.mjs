// Proposed atomic v1 admission and bounded SC reference. No guest or weak-memory proof.
function verify() {
  const orders=["Relaxed","Acquire","Release","AcqRel","SeqCst"];
  const valid=(op,o)=>orders.includes(o)&&({load:!["Release","AcqRel"].includes(o),store:!["Acquire","AcqRel"].includes(o),rmw:true,fence:o!=="Relaxed"}[op]===true);
  const cas=(s,f)=>valid("rmw",s)&&valid("load",f)&&(f==="Relaxed"||f==="Acquire"&&["Acquire","AcqRel","SeqCst"].includes(s)||f==="SeqCst"&&s==="SeqCst");
  const expected=["10000","11000","10000","11000","11001"];
  let checks=0;
  function check(ok,label){checks++;if(!ok)throw Error(label);}
  for(const [op,bits] of Object.entries({load:"11001",store:"10101",rmw:"11111",fence:"01111"}))
    orders.forEach((o,i)=>check(valid(op,o)===(bits[i]==="1"),op+o));
  orders.forEach((s,i)=>orders.forEach((f,j)=>check(cas(s,f)===(expected[i][j]==="1"),s+f)));
  for(const op of ["load","store","rmw","fence","unknown"])check(!valid(op,"unknown"),"unknown");
  check(!cas("unknown","Relaxed"),"unknown success");
  check(!cas("SeqCst","unknown"),"unknown failure");
  let states=0,edges=0;
  // Bounded SC histories: two clients each attempt two explicit CAS replacements with caller-computed modular desired values (NOT fetch_add); expected
  // value is separately loaded; every failed CAS returns actual observed value.
  for(const bits of [2,3]){
    const mod=2**bits;
    const initial={v:mod-1,p:[0,0],expected:[-1,-1],success:0};
    const key=s=>JSON.stringify(s);
    const seen=new Set([key(initial)]),queue=[initial];
    for(let i=0;i<queue.length;i++){
      const s=queue[i];states++;
      check(s.v===(mod-1+s.success)%mod,"explicit CAS replacement conservation");
      for(let a=0;a<2;a++){
        if(s.p[a]===4)continue;
        const t=JSON.parse(key(s));t.p[a]++;
        if(s.p[a]%2===0)t.expected[a]=s.v;
        else {
          const old=s.v,expectedValue=s.expected[a],ok=old===expectedValue;
          const result={observed:old,exchanged:ok};
          if(ok){t.v=(expectedValue+1)%mod;t.success++;}
          check(result.observed===s.v&&result.exchanged===(s.v===expectedValue),"CAS receipt");
          check(ok||t.v===s.v,"failed CAS changed value");
          t.expected[a]=-1;
        }
        edges++;
        if(!seen.has(key(t))){seen.add(key(t));queue.push(t);}
      }
    }
  }
  // Negative controls ensure reference table catches common invalid rules.
  check(!cas("Release","Acquire"),"release-success acquire-failure");
  check(!cas("Acquire","SeqCst"),"failure stronger than success");
  check(!valid("load","Release"),"release load");
  check(!valid("store","Acquire"),"acquire store");
  return {checks,states,edges,scope:"bounded SC reference, not compiler execution"};
}
console.log(JSON.stringify(verify()));
