// Run: node formal/sans-io-framing-bounded-v1.mjs
// Proposal only: bounded exhaustive checking, not production or unbounded proof.
function suite() {
  // Reference-only finite framing model. Alphabet 0..3, length header 0..2,
  // at most five input bytes. Not an Atto guest, transport or production codec.
  // Pure transition returns new state and emitted frames; effects belong to driver.
  const max=2;
  const initial=()=>({phase:"open",need:-1,held:[]});
  const end=phase=>({phase,need:-1,held:[]});
  function step(s,event,mutation="") {
    if(s.phase!=="open" && mutation!=="resurrect") return [s,[]];
    if(event.kind==="cancel") return [end("cancelled"),[]];
    if(event.kind==="eof") return [end(s.need===-1?"closed":"truncated"),[]];
    let next=s, out=[];
    for(const b of event.bytes) {
      if(next.phase!=="open") break;
      if(next.need===-1) {
        if(b>max && mutation!=="ignore_limit") next=end("invalid");
        else if(b===0) out.push([]);
        else next={phase:"open",need:b,held:[]};
      } else {
        const held=[...next.held,b];
        if(held.length===next.need) {out.push(held);next=initial();}
        else next={...next,held};
      }
    }
    return [next,out];
  }
  // Independent whole-prefix oracle: consumes complete slices by index.
  function oracle(bytes) {
    let i=0, out=[];
    while(i<bytes.length) {
      const n=bytes[i++];
      if(n>max) return [end("invalid"),out];
      if(bytes.length-i<n) return [{phase:"open",need:n,held:bytes.slice(i)},out];
      out.push(bytes.slice(i,i+n));i+=n;
    }
    return [initial(),out];
  }
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function assert(ok,msg){if(!ok) throw Error(msg);}
  function check(s) {
    assert(s.held.length<=max,"storage bound");
    assert(s.phase==="open" ? (s.need===-1?s.held.length===0:s.need>=1&&s.need<=max&&s.held.length<s.need) : s.need===-1&&s.held.length===0,"state invariant");
  }
  function* words(n,prefix=[]) {
    if(!n){yield prefix;return;}
    for(let b=0;b<4;b++) yield* words(n-1,[...prefix,b]);
  }
  function* partitions(bytes) {
    if(!bytes.length){yield [];return;}
    for(let mask=0;mask<(1<<(bytes.length-1));mask++){
      let chunks=[],start=0;
      for(let i=1;i<bytes.length;i++) if(mask&(1<<(i-1))){chunks.push(bytes.slice(start,i));start=i;}
      chunks.push(bytes.slice(start));yield chunks;
    }
  }
  let inputs=0,splits=0,prefixes=0,terminalChecks=0;
  const probes=[{kind:"feed",bytes:[0]},{kind:"feed",bytes:[3]},{kind:"feed",bytes:[]},{kind:"cancel"},{kind:"eof"}];
  function terminal(s) {
    check(s);
    for(const ev of probes){assert(eq(step(s,ev),[s,[]]),"terminal absorption");terminalChecks++;}
  }
  for(let n=0;n<=5;n++) for(const bytes of words(n)) {
    inputs++;
    for(const chunks of partitions(bytes)) {
      splits++;let s=initial(), out=[], prefix=[];
      for(const chunk of [[],...chunks,[]]) {
        const prior=JSON.stringify(s), input=JSON.stringify(chunk);
        const [next,frames]=step(s,{kind:"feed",bytes:chunk});
        assert(JSON.stringify(s)===prior&&JSON.stringify(chunk)===input,"pure transition");
        s=next;out=out.concat(frames);prefix=prefix.concat(chunk);prefixes++;
        check(s);assert(eq([s,out],oracle(prefix)),"prefix partition equivalence");
        const [c,co]=step(s,{kind:"cancel"});
        assert(eq(co,[])&&c.phase===(s.phase==="open"?"cancelled":s.phase),"cancel outcome");
        terminal(c);
        const [e,eo]=step(s,{kind:"eof"});
        assert(eq(eo,[])&&e.phase===(s.phase==="open"?(s.need===-1?"closed":"truncated"):s.phase),"EOF outcome");
        terminal(e);
      }
      assert(eq([s,out],oracle(bytes)),"final partition equivalence");
    }
  }
  // Nonvacuity/mutation controls: deliberately wrong variants must disagree.
  assert(!eq(step(initial(),{kind:"feed",bytes:[3]},"ignore_limit"),oracle([3])),"limit mutant survived");
  const cancelled=end("cancelled");
  assert(!eq(step(cancelled,{kind:"eof"},"resurrect"),[cancelled,[]]),"terminal mutant survived");
  assert(!eq(oracle([1,2]),oracle([2,1])),"ordering control");
  assert(inputs===1365&&splits===18725,"enumeration completeness");
  return {inputs,splits,prefixes,terminalChecks,mutationControls:3,scope:"bounded reference only; every compiler/guest NOT_EXECUTED"};
}
console.log(JSON.stringify(suite()));
