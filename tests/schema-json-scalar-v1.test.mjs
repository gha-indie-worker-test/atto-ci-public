import { importJsonSchema, exportJsonSchema } from "../reference/schema-json-scalar-v1.mjs";
import { canonicalSchema } from "../reference/schema-ir-scalar-v1.mjs";

function testJsonProfile(importJsonSchema,exportJsonSchema,canonicalSchema){
  const document={$schema:"https://json-schema.org/draft/2020-12/schema",type:"object",additionalProperties:false,properties:{email:{type:"string"},name:{type:["null","string"]},active:{type:"boolean"}},required:["email","name"]};
  const identity={id:"user_v1",name:"user",fields:{email:"f1",name:"f2",active:"f3"}};
  const copy=x=>JSON.parse(JSON.stringify(x));
  const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error("not equal")};
  const reject=fn=>{let failed=false;try{fn()}catch{failed=true}if(!failed)throw Error("expected rejection")};
  const tests=[];const run=(name,fn)=>{fn();tests.push(name)};
  const ir=importJsonSchema(document,identity);
  run("exact IR roundtrip",()=>{const out=exportJsonSchema(ir);eq(canonicalSchema(importJsonSchema(out.document,out.identity)),canonicalSchema(ir))});
  run("null and presence distinct",()=>eq(ir.objects[0].fields.map(f=>[f.id,f.required,f.nullable]),[["f1",true,false],["f2",true,true],["f3",false,false]]));
  run("identity preserved",()=>eq(exportJsonSchema(ir).identity,identity));
  run("canonical output order",()=>{const x=copy(document);x.required.reverse();x.properties=Object.fromEntries(Object.entries(x.properties).reverse());eq(exportJsonSchema(importJsonSchema(x,identity)),exportJsonSchema(ir))});
  run("open objects reject",()=>reject(()=>importJsonSchema({...document,additionalProperties:true},identity)));
  run("allOf rejects rather than approximates",()=>reject(()=>importJsonSchema({...document,allOf:[]},identity)));
  run("ref rejects",()=>{const x=copy(document);x.properties.email={$ref:"https://example.invalid/schema"};reject(()=>importJsonSchema(x,identity))});
  run("constraint loss rejects",()=>{const x=copy(document);x.properties.email.minLength=1;reject(()=>importJsonSchema(x,identity))});
  run("integer rejects",()=>{const x=copy(document);x.properties.email.type="integer";reject(()=>importJsonSchema(x,identity))});
  run("duplicate required rejects",()=>reject(()=>importJsonSchema({...document,required:["email","email"]},identity)));
  run("unknown required rejects",()=>reject(()=>importJsonSchema({...document,required:["missing"]},identity)));
  run("missing identity rejects",()=>reject(()=>importJsonSchema(document,{...identity,fields:{email:"f1"}})));
  run("duplicate field identity rejects",()=>reject(()=>importJsonSchema(document,{...identity,fields:{email:"f1",name:"f1",active:"f3"}})));
  run("DB projection rejects",()=>{const x=copy(ir);x.profile="sqlite";x.objects[0].kind="table";x.objects[0].fields.forEach(f=>f.required=true);reject(()=>exportJsonSchema(x))});
  run("nonrepresentable scalar export rejects",()=>{const x=copy(ir);x.objects[0].fields[0].type="i64";reject(()=>exportJsonSchema(x))});
  run("multi-record projection rejects",()=>{const x=copy(ir);x.objects.push({...x.objects[0],id:"other",name:"other"});reject(()=>exportJsonSchema(x))});
  return tests;
}

const passed = testJsonProfile(importJsonSchema, exportJsonSchema, canonicalSchema);
console.log(`${passed.length} JSON Schema scalar profile host checks passed`);
