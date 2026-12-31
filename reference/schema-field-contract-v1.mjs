import { normalizeSchema } from "./schema-ir-scalar-v1.mjs";

// Closed writer records, open field-obligation contracts; pure static subset.
export function verifyScalarContracts(schema, refinements, requiredNames, contracts) {
  const fail=m=>{throw Error("E_SCHEMA_CONTRACT: "+m)};
  const exact=(v,keys)=>{if(v===null||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))fail("invalid shape")};
  const array=(v,limit)=>{if(!Array.isArray(v)||v.length>limit)fail("invalid array or budget");return v};
  const ident=v=>{if(typeof v!=="string"||!/^[a-z][a-z0-9_]{0,63}$/.test(v))fail("invalid identifier");return v};
  const lo=-(1n<<63n),hi=(1n<<63n)-1n;
  const integer=v=>{if(typeof v!=="string"||v.length>20||! /^(?:0|-?[1-9][0-9]*)$/.test(v))fail("noncanonical integer");const n=BigInt(v);if(n<lo||n>hi)fail("integer out of range");return n};
  const interval=(min,max)=>{const a=integer(min),b=integer(max);if(a>b)fail("empty range");return [a,b]};
  const s=normalizeSchema(schema);
  if(s.profile!=="data"||s.objects.length!==1)fail("single data record required");
  const fields=new Map(s.objects[0].fields.map(f=>[f.name,f]));
  const ranges=new Map();
  for(const r of array(refinements,256)){
    exact(r,["field","min","max"]);const n=ident(r.field);
    if(fields.get(n)?.type!=="i64"||ranges.has(n))fail("unknown, duplicate or noninteger refinement");
    ranges.set(n,interval(r.min,r.max));
  }
  const declared=new Map();
  for(const c of array(contracts,128)){
    exact(c,["name","fields"]);const n=ident(c.name);
    if(declared.has(n))fail("duplicate contract");
    const requirements=new Map();
    for(const f of array(c.fields,256)){
      exact(f,["name","type","required","nullable","range"]);
      const key=ident(f.name);
      if(requirements.has(key)||!["bool","i64","string","bytes"].includes(f.type)||typeof f.required!=="boolean"||typeof f.nullable!=="boolean")fail("invalid field obligation");
      let bounds=null;
      if(f.range!==null){if(f.type!=="i64")fail("range requires i64");exact(f.range,["min","max"]);bounds=interval(f.range.min,f.range.max)}
      requirements.set(key,{...f,bounds});
    }
    declared.set(n,requirements);
  }
  const required=array(requiredNames,128).map(ident);
  if(new Set(required).size!==required.length)fail("duplicate required contract");
  const results=[];
  for(const n of [...required].sort()){
    const c=declared.get(n);
    if(!c){results.push({name:n,status:"unknown",issues:[{field:null,reason:"missing_contract"}]});continue}
    const issues=[];
    for(const [key,r] of [...c.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0)){
      const f=fields.get(key);
      if(!f){if(r.required)issues.push({field:key,reason:"missing_field"});continue}
      if(r.required&&!f.required)issues.push({field:key,reason:"field_may_be_absent"});
      if(!r.nullable&&f.nullable)issues.push({field:key,reason:"field_may_be_null"});
      if(r.type!==f.type)issues.push({field:key,reason:"type_mismatch"});
      else if(r.bounds){
        const [a,b]=ranges.get(key)??[lo,hi];
        if(a<r.bounds[0]||b>r.bounds[1])issues.push({field:key,reason:"range_not_contained"});
      }
    }
    results.push({name:n,status:issues.length?"disproven":"proven",issues});
  }
  return {admitted:results.every(r=>r.status==="proven"),results};
}
