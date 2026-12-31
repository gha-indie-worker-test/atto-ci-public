import { readFileSync } from 'node:fs';
const {instance} = await WebAssembly.instantiate(readFileSync(process.argv[2]));
const {run_sequence,sequence_output,sequence_trace} = instance.exports;
const lo=-(1n<<63n), hi=(1n<<63n)-1n;
const v=[lo,lo+1n,-65536n,-42n,-1n,0n,1n,42n,65536n,hi-1n,hi];
const priors=[lo,12345n,hi];
let count=0,fail=0,early=0,late=0;
for (const a of v) for (const b of v) for (const p of priors) {
  const ok=a!==lo && b!==lo;
  const x=a<0n?-a:a,y=b<0n?-b:b;
  const wanted=ok?(x>y?x:y):p;
  const trace=a===lo?1:12;
  if(run_sequence(a,b,p)!==Number(ok)||sequence_output()!==wanted||sequence_trace()!==trace)
    throw Error(`mismatch ${a},${b},${p}`);
  console.log(`${a},${b},${p},${Number(ok)},${wanted},${trace}`);
  count++; if(!ok) { fail++; if(a===lo)early++;else late++; }
}
console.error(`cases=${count} failures=${fail} early=${early} late=${late}`);
