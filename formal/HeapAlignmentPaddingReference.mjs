// Independent mathematical reference, not production allocator refinement.
// Euclidean division: raw=q*a+r, 0<=r<a. If r=0 pad=0; otherwise pad=a-r.
// Thus 0<=pad<a, raw+pad is divisible by a, and raw+pad-a<raw.
// raw<2*cap, a<=cap/2, so aligned<4*cap; use widened arithmetic.
// Exhaustive reduced widths plus targeted full 32-bit boundaries; no concurrency claim.
function verify() {
  const counts={exhaustive:0,boundary32:0};
  const mutants={fullPad:0,roundDown:0,narrowAligned:0,narrowRaw:0};
  function check(raw,a,cap,group) {
    const pad=(a-raw%a)%a, aligned=raw+pad;
    const oracle=((raw+a-1n)/a)*a;
    const valid=(p,x)=>p>=0n&&p<a&&x===raw+p&&x===oracle&&x%a===0n&&x>=raw&&(x-a)<raw&&x<4n*cap;
    if(!valid(pad,aligned))throw Error(`alignment invariant ${raw}/${a}/${cap}`);
    counts[group]++;
    const wrong=[["fullPad",a-raw%a,raw+(a-raw%a)],["roundDown",-(raw%a),raw-raw%a],["narrowAligned",pad,aligned%cap],["narrowRaw",(a-(raw%cap)%a)%a,(raw%cap)+(a-(raw%cap)%a)%a]];
    for(const [k,p,x] of wrong) if(!valid(p,x))mutants[k]++;
  }
  for(let w=1n;w<=8n;w++){
    const cap=1n<<w;
    for(let raw=0n;raw<2n*cap;raw++)for(let a=1n;a<=cap/2n;a++)check(raw,a,cap,"exhaustive");
  }
  const cap=1n<<32n;
  const aligns=new Set([1n,2n,3n,5n,7n,31n,63n,255n,4095n,65535n,cap/2n-1n,cap/2n]);
  for(let i=0n;i<=31n;i++){const p=1n<<i;for(const a of [p-1n,p,p+1n])if(a>=1n&&a<=cap/2n)aligns.add(a);}
  for(const a of aligns){
    const raws=new Set([0n,1n,cap-1n,cap,cap+1n,2n*cap-1n]);
    for(const k of [0n,1n,2n,cap/a,(2n*cap-1n)/a])for(const d of [-1n,0n,1n]){
      const r=k*a+d;if(r>=0n&&r<2n*cap)raws.add(r);
    }
    for(const raw of raws)check(raw,a,cap,"boundary32");
  }
  if(Object.values(mutants).some(n=>n===0))throw Error("missing mutation control");
  return {counts,mutants};
}
console.log(JSON.stringify(verify()));
