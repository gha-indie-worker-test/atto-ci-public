// Abstract endpoint admission and closed-data copy reference. Not production or guest proof.
// Run: node formal/actor-copy-domain-v1.mjs
function verifyDelivery() {
  const assert=(x,m)=>{if(!x)throw Error(m)};
  const domains=["shared","isolated","untrusted","unknown"];
  const modes=["deep_copy","serialize_reconstruct","transfer","frozen_share","read_lease","write_lease","guarded_share","adopt_fresh_copy","adopt_original"];
  const keys=["sameDomain","authorized","graphProof","freshProof","bounded"];
  function actual(s,d,m,f) {
    if(!f.authorized||!f.bounded||!f.graphProof||s==="unknown"||d==="unknown")return false;
    if(m==="deep_copy"||m==="serialize_reconstruct")return true;
    if(m==="adopt_fresh_copy")return f.sameDomain&&f.freshProof;
    if(m==="adopt_original")return false;
    return s==="shared"&&d==="shared"&&f.sameDomain;
  }
  // Independently stated acceptance sets: policy does not grant authority.
  let cases=0,allowed=0;
  for(const s of domains)for(const d of domains)for(const m of modes)for(let bits=0;bits<32;bits++){
    const f=Object.fromEntries(keys.map((k,i)=>[k,Boolean(bits&(1<<i))]));
    const base=f.authorized&&f.graphProof&&f.bounded&&![s,d].includes("unknown");
    const eligible=new Set(["deep_copy","serialize_reconstruct"]);
    if(f.freshProof&&f.sameDomain)eligible.add("adopt_fresh_copy");
    if(s===d&&s==="shared"&&f.sameDomain)for(const mode of ["transfer","frozen_share","read_lease","write_lease","guarded_share"])eligible.add(mode);
    const expected=base&&eligible.has(m);
    const got=actual(s,d,m,f);assert(got===expected,`${s}/${d}/${m}/${bits}`);cases++;allowed+=Number(got);
  }
  // A small graph-copy reference for closed plain-data records; intentionally
  // not a production copier, reflection API, or proof of native allocation.
  function copy(root,budget) {
    const memo=new Map();
    function walk(v){
      if(v===null||["boolean","string","number"].includes(typeof v))return v;
      assert(typeof v==="object"&&(Array.isArray(v)||Object.getPrototypeOf(v)===Object.prototype),"unsupported resource");
      if(memo.has(v))return memo.get(v);
      assert(memo.size<budget,"graph budget");
      const target=Array.isArray(v)?[]:{};memo.set(v,target);
      for(const k of Reflect.ownKeys(v)){
        if(Array.isArray(v)&&k==="length")continue;
        assert(typeof k==="string"&&k!=="__proto__","unsupported key");
        const desc=Object.getOwnPropertyDescriptor(v,k);assert(desc&&"value" in desc&&desc.enumerable,"unsupported property");
        Object.defineProperty(target,k,{value:walk(desc.value),enumerable:true,writable:true,configurable:true});
      }
      return target;
    }
    return walk(root);
  }
  const nested={value:42},original={a:nested,b:nested,arr:[nested]};original.self=original;
  const first=copy(original,3),second=copy(original,3);
  assert(first!==original&&second!==first&&second!==original,"root alias");
  assert(first.a===first.b&&first.a===first.arr[0]&&first.self===first,"topology");
  assert(second.a!==first.a&&first.a!==nested&&second.a!==nested,"cross-recipient alias");
  first.a.value=99;assert(original.a.value===42&&second.a.value===42,"mutation isolation");
  const negatives=[()=>copy(original,2),()=>copy({fn:()=>0},4),()=>copy({handle:new Date()},4),()=>copy({get x(){throw Error("getter invoked")}},4)];
  for(const f of negatives){let rejected=false;try{f()}catch{rejected=true}assert(rejected,"negative accepted")}
  return {matrixCases:cases,allowed,rejected:cases-allowed,graphControls:4,graphNegativeCases:negatives.length};
}
console.log(JSON.stringify(verifyDelivery(), null, 2));
