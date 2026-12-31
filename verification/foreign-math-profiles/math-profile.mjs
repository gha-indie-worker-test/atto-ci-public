const lo=-(1n<<63n), hi=(1n<<63n)-1n;
const v=[lo,lo+1n,-65536n,-42n,-1n,0n,1n,42n,65536n,hi-1n,hi];
const min=(a,b)=>a<b?a:b, max=(a,b)=>a>b?a:b;
let cases=0, failures=0;
for(const a of v) for(const b of v) for(const c of v) {
  const mag=a<0n?-a:a;
  const wrap=BigInt.asIntN(64,mag);
  const result=max(min(b,c),wrap);
  const ok=mag<=hi;
  const checked=ok?max(min(b,c),mag):12345n;
  console.log(`${a},${b},${c},${result},${ok},${checked}`);
  cases++; if(!ok) failures++;
}
console.error(`cases=${cases} checked_failures=${failures}`);
