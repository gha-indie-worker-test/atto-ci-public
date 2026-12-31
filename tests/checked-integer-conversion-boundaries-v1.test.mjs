// Independent reference only: no Atto compiler or guest execution.
// Integer ranges: atto-spec language/numeric-semantics-v1.md; checked casts: spec PR #242.
// Compare explicit interval admission to independent BigInt bit projection.
import assert from 'node:assert/strict';
import test from 'node:test';

function matrix(assert) {
  const types = [8,16,32,64].flatMap(bits=>[true,false].map(signed=>({bits,signed,name:(signed?"i":"u")+bits})));
  function range(t) {const top=1n<<BigInt(t.bits-(t.signed?1:0));return [t.signed?-top:0n,top-1n];}
  function fits(x,t) {const [lo,hi]=range(t);return x>=lo&&x<=hi;}
  function cast(x,t) {return fits(x,t)?x:null;}
  function projection(x,t) {return t.signed?BigInt.asIntN(t.bits,x):BigInt.asUintN(t.bits,x);}
  function oracle(x,t) {const y=projection(x,t);return x===y?y:null;}
  const boundary=new Set([0n,1n,-1n]);
  for(const t of types) for(const edge of range(t)) for(let delta=-2n;delta<=2n;delta++) boundary.add(edge+delta);
  let seed=0x4e554d45524943n;
  const random=()=>{seed=BigInt.asUintN(64,seed*6364136223846793005n+1442695040888963407n);return seed;};
  let pairs=0,accepted=0,rejected=0,roundTrips=0,compositions=0,blockedIntermediate=0;
  const mutants={wrapping:0,alwaysSigned:0,alwaysUnsigned:0,excludeMin:0,excludeMax:0,numberRoundTrip:0};
  for(const source of types) {
    const values=new Set([...boundary].filter(x=>fits(x,source)));
    if(source.bits===8){const [lo,hi]=range(source);for(let x=lo;x<=hi;x++) values.add(x);}
    for(let i=0;i<512;i++) values.add(projection(random(),source));
    for(const value of values) for(const target of types) {
      assert(fits(value,source),"invalid source sample");
      const actual=cast(value,target), expected=oracle(value,target);
      assert(actual===expected,`${source.name} -> ${target.name}: ${value}`);
      pairs++;
      if(actual!==null) {
        accepted++;
        assert(cast(actual,source)===value,"round trip lost exact value");
        roundTrips++;
      } else rejected++;
      const [lo,hi]=range(target);
      const variants={
        wrapping:projection(value,target),
        alwaysSigned:oracle(value,{...target,signed:true}),
        alwaysUnsigned:oracle(value,{...target,signed:false}),
        excludeMin:value>lo&&value<=hi?value:null,
        excludeMax:value>=lo&&value<hi?value:null,
        numberRoundTrip:cast(BigInt(Number(value)),target)
      };
      for(const [name,result] of Object.entries(variants)) if(result!==expected) mutants[name]++;
      for(const intermediate of types) {
        const first=cast(value,intermediate);
        const through=first===null?null:cast(first,target);
        const independent=oracle(value,intermediate)===null?null:expected;
        assert(through===independent,"composition changed admission or value");
        if(through!==null){assert(through===actual,"composition changed value");compositions++;}
        if(first===null&&actual!==null)blockedIntermediate++;
      }
    }
  }
  assert(pairs===accepted+rejected&&roundTrips===accepted,"census mismatch");
  assert(accepted>0&&rejected>0&&blockedIntermediate>0,"missing admission controls");
  for(const [name,count] of Object.entries(mutants))assert(count>0,`undetected mutant: ${name}`);
  return {pairs,accepted,rejected,roundTrips,compositions,blockedIntermediate,mutants};
}

test('checked integer conversion boundaries and composition', () => {
  const census=matrix(assert.ok);
  assert.deepEqual(census, {
  "pairs": 30400,
  "accepted": 14548,
  "rejected": 15852,
  "roundTrips": 14548,
  "compositions": 72464,
  "blockedIntermediate": 43920,
  "mutants": {
    "wrapping": 15852,
    "alwaysSigned": 3132,
    "alwaysUnsigned": 3132,
    "excludeMin": 42,
    "excludeMax": 36,
    "numberRoundTrip": 1553
  }
});
});
