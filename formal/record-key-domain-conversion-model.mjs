// ASCII subset exact key conversion model; no production compiler proof.
function verifyKeyDomainConversion(){
 const keys=["v","r","Name","name","first name","é","e\u0301","", "\u0000"];
 const values=[0,1];let checked=0,accepted=0,rejected=0;const witnesses={};
 const valid=k=>/^[A-Za-z_][A-Za-z0-9_]*$/.test(k);
 function convert(entries,expected,omit=""){
  const out=new Map();
  for(const [k,v] of entries){if(omit!=="label"&&!valid(k))return null;if(omit!=="duplicate"&&out.has(k))return null;if(omit!=="extra"&&!expected.has(k))return null;out.set(k,v);}
  if(omit!=="missing"&&[...expected].some(k=>!out.has(k)))return null;
  return out;
 }
 const oracle=(entries,expected)=>entries.length===expected.size&&entries.every(([k],i)=>valid(k)&&expected.has(k)&&entries.findIndex(e=>e[0]===k)===i);
 const targets=[new Set(),new Set(["v"]),new Set(["r"]),new Set(["v","r"]),new Set(["Name","name"]),new Set(["first name"]),new Set(["é"])];
 function visit(entries,depth){for(const target of targets){const wanted=oracle(entries,target);const got=convert(entries,target);checked++;if(Boolean(got)!==wanted||got&&entries.some(([k,v])=>got.get(k)!==v))throw Error("conversion mismatch");if(got)accepted++;else rejected++;
 for(const m of ["label","duplicate","extra","missing"]){if(!witnesses[m]&&Boolean(convert(entries,target,m))!==wanted)witnesses[m]={entries,target:[...target]};}}
 if(depth)for(const k of keys)for(const v of values)visit([...entries,[k,v]],depth-1);
 }
 visit([],3);if(Object.keys(witnesses).length!==4)throw Error("missing mutation witnesses");
 return {checked,accepted,rejected,mutants:Object.keys(witnesses).length,witnesses,scope:"ASCII subset fixed shape; host model only"};
}
console.log(JSON.stringify(verifyKeyDomainConversion()));
