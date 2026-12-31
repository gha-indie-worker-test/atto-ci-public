import {normalizeSchema,canonicalSchema} from "../reference/schema-ir-scalar-v1.mjs";
import {exportJsonSchema,importJsonSchema} from "../reference/schema-json-scalar-v1.mjs";
import {projectTypeSpec} from "../reference/schema-typespec-projection-v1.mjs";
function exerciseSchemaProjectionComposition(normalizeSchema,canonicalSchema,exportJsonSchema,importJsonSchema,projectTypeSpec){
  let checks=0;const ok=v=>{if(!v)throw Error("check "+checks);checks++};
  const reject=f=>{let bad=false;try{f()}catch{bad=true}ok(bad)};
  const profiles=["bool","i64","string","bytes"].flatMap(type=>[false,true].flatMap(required=>[false,true].map(nullable=>({type,required,nullable}))));
  const make=(a,b)=>({schema:"atto.schema-ir.scalar.v1",profile:"data",objects:[{id:"u",name:"user",kind:"record",fields:[{id:"b",name:"name",...b},{id:"a",name:"age",...a}]}]});
  let exact=0,unsupported=0;
  for(const a of profiles)for(const b of profiles){
    const s=make(a,b),reverse=make(a,b);reverse.objects[0].fields.reverse();
    ok(canonicalSchema(s)===canonicalSchema(reverse));
    const p=projectTypeSpec(s,"projection");
    ok(JSON.stringify(p)===JSON.stringify(projectTypeSpec(reverse,"projection")));
    ok(p.status==="projection"&&p.qualification==="NOT_EXECUTED");
    reject(()=>projectTypeSpec(s,"strict"));
    if([a,b].every(x=>["bool","string"].includes(x.type))){
      const j=exportJsonSchema(s);
      ok(canonicalSchema(importJsonSchema(j.document,j.identity))===canonicalSchema(s));exact++;
    }else{reject(()=>exportJsonSchema(s));unsupported++}
  }
  ok(exact===64&&unsupported===192);
  const source="define schema user as optional nullable string name; i64 age; end";
  const ir=make({type:"i64",required:true,nullable:false},{type:"string",required:false,nullable:true});
  const canonical=canonicalSchema(ir);
  ok(canonical==='{"objects":[{"fields":[{"id":"a","name":"age","nullable":false,"required":true,"type":"i64"},{"id":"b","name":"name","nullable":true,"required":false,"type":"string"}],"id":"u","kind":"record","name":"user"}],"profile":"data","schema":"atto.schema-ir.scalar.v1"}');
  return {checks,profiles:profiles.length,pairs:exact+unsupported,exact,unsupported,vector:{source,identity:{object_id:"u",object_name:"user",fields:[{id:"b",name:"name"},{id:"a",name:"age"}]},canonical_utf8:canonical,typeSpec:projectTypeSpec(ir,"projection"),compiler_evidence:"NOT_EXECUTED"}};
}
console.log(exerciseSchemaProjectionComposition(normalizeSchema,canonicalSchema,exportJsonSchema,importJsonSchema,projectTypeSpec));
