// Source-free host reference ONLY: no Atto guest, IR, or parity evidence.
// Same ordered runtime pair generator as Forge #499 commit eebc090d6cc9f0bcff9434d80682412903ca128f.
// Additive to checked-i64-all-backends-v1; no existing contract or evidence is replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

function reference() {
  const lo=-(1n<<63n), hi=(1n<<63n)-1n, mask=(1n<<64n)-1n, sign=1n<<63n;
  const fit=x=>lo<=x&&x<=hi;
  const signed=x=>BigInt.asIntN(64,x);
  const value=x=>`value:${x}`;
  function exact(a,b) {
    const p=a*10n;
    if(!fit(p))return "multiply_overflow";
    const r=p+b;
    return fit(r)?value(r):"add_overflow";
  }
  function bit_add(a,b) {
    const x=a&mask,y=b&mask,z=(x+y)&mask;
    return ((x^z)&(y^z)&sign)!==0n?null:signed(z);
  }
  function independent(a,b) {
    let p=0n;
    for(let i=0;i<10;i++){p=bit_add(p,a);if(p===null)return "multiply_overflow";}
    const r=bit_add(p,b);
    return r===null?"add_overflow":value(r);
  }
  function guarded(a,b) {
    if(a<lo/10n||a>hi/10n)return "multiply_overflow";
    const p=a*10n;
    if((b>0n&&p>hi-b)||(b<0n&&p<lo-b))return "add_overflow";
    return value(p+b);
  }
  const edges=[lo,lo+1n,lo+2n,lo+9n,lo/10n-1n,lo/10n,lo/10n+1n,-11n,-10n,-2n,-1n,0n,1n,2n,9n,10n,11n,hi/10n-1n,hi/10n,hi/10n+1n,hi-9n,hi-2n,hi-1n,hi];
  function* pairs(){
    for(const a of edges)for(const b of edges)yield [a,b];
    for(let a=-16n;a<=16n;a++)for(let b=-16n;b<=16n;b++)yield [a,b];
    let seed=42864n;
    const next=()=>{
      seed=(seed^(seed<<13n))&mask;
      seed=(seed^(seed>>7n))&mask;
      seed=(seed^(seed<<17n))&mask;
      return signed(seed);
    };
    for(let i=0;i<4096;i++){
      const a=next(),b=next(),c=next()/10n,p=c*10n,t=p>=0n?hi-p:lo-p;
      yield [a,b];yield [c,b];yield [c,t];yield [c,t+(p>=0n?-1n:1n)];yield [c,p===0n?t:t+(p>=0n?1n:-1n)];
    }
    yield [hi/10n+1n,-3n];yield [lo/10n-1n,2n];
  }
  const counts={value:0,multiply_overflow:0,add_overflow:0},mutations={swap:0,fuse:0,wrap:0,wrong_factor:0}, rows=[];
  let cases=0,final_fit_after_multiply_overflow=0;
  for(const [a,b] of pairs()){
    if(!fit(a)||!fit(b))throw new Error("non-i64 input");
    const expected=exact(a,b);
    if(independent(a,b)!==expected||guarded(a,b)!==expected)throw new Error(`oracle disagreement ${a} ${b}`);
    const category=expected.split(":")[0];counts[category]++;cases++;
    const r=a*10n+b;
    if(category==="multiply_overflow"&&fit(r))final_fit_after_multiply_overflow++;
    const p9=a*9n,r9=p9+b;
    const wrong={swap:exact(b,a),fuse:fit(r)?value(r):"add_overflow",wrap:value(signed(r)),wrong_factor:!fit(p9)?"multiply_overflow":fit(r9)?value(r9):"add_overflow"};
    for(const k of Object.keys(wrong))if(wrong[k]!==expected)mutations[k]++;
    rows.push(`${a}\t${b}\t${expected}\n`);
  }
  return {cases,counts,mutations,final_fit_after_multiply_overflow,rows:rows.join("")};
}

export { reference };
test('checked tuple stage: independent oracles agree and unsafe rewrites are detected', () => {
  const {rows,...actual}=reference();
  assert.deepEqual(actual,{
  "cases": 22147,
  "counts": {
    "value": 12862,
    "multiply_overflow": 3939,
    "add_overflow": 5346
  },
  "mutations": {
    "swap": 18618,
    "fuse": 3939,
    "wrap": 9285,
    "wrong_factor": 17157
  },
  "final_fit_after_multiply_overflow": 125
});
  const digest=createHash('sha256').update(rows,'ascii').digest('hex');
  assert.equal(digest,'fc10dc25f6c8fbaa2ebbd6eedc7ec0eafa70679cb94c5198847bb82782ed07bc');
  console.log('ATTO_CHECKED_TUPLE_STAGE_REFERENCE_ONLY',digest,JSON.stringify(actual));
});
