import { readFileSync } from "node:fs";
import { normalizeSchema, canonicalSchema } from "../reference/schema-ir-scalar-v1.mjs";
import { decodeCanonicalSchema, parseSchemaHeader, formatSchemaHeader, recordCompatibility } from "../reference/schema-admission-v1.mjs";
const field=(name,required=true,nullable=false,type="bool")=>({id:name,name,type,required,nullable});
const record=fields=>({schema:"atto.schema-ir.scalar.v1",profile:"data",objects:[{id:"user",name:"user",kind:"record",fields}]});
const base=record([field("x")]);const wire=canonicalSchema(base);
const checks=[];const run=(n,f)=>{f();checks.push(n)};const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error("mismatch")};const reject=f=>{let ok=false;try{f()}catch{ok=true}if(!ok)throw Error("must reject")};
run("canonical wire roundtrip",()=>eq(decodeCanonicalSchema(wire),normalizeSchema(base)));
for(const [name,value] of [["duplicate key",wire.replace('"profile":"data"','"profile":"data","profile":"data"')],["escaped key",wire.replace('"profile"','"\\u0070rofile"')],["whitespace"," "+wire],["trailing newline",wire+"\n"],["bad JSON",wire.slice(0,-1)],["nonascii",wire.replace('"user"','"usér"')],["oversize"," ".repeat(1048577)],["wrong type",{}],["key order",JSON.stringify(base)]])run(name,()=>reject(()=>decodeCanonicalSchema(value)));
const good=["define schema X as","define pub schema X implements Y extends Z conforms A,B as","define schema X conforms A implements Y extends Z as","define schema X extends Z implements Y conforms A as","define\nschema X\nas"];
for(const s of good)run("header "+s,()=>eq(parseSchemaHeader(formatSchemaHeader(s)),parseSchemaHeader(s)));
const bad=["define schema X extends A,B as","define schema X implements A implements B as","define schema X conforms A,A as","define class X conforms A as","define schema X conforms as","define schema X implements as","define schema X as end","define schema X<T> as","define schema X extends A.B as","define schema X extends A extends B as","define schema X conforms A, as","define schema contract as","define schema X nope A as","define schema X","define schema X // comment\nas","define schema xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx as"];
for(const s of bad)run("reject "+s,()=>reject(()=>parseSchemaHeader(s)));
run("canonical order",()=>eq(formatSchemaHeader(good[1]),"define pub schema X extends Z implements Y conforms A, B as"));
const variants=[null,...["bool","string"].flatMap(type=>[true,false].flatMap(required=>[true,false].map(nullable=>({type,required,nullable}))))];
const schemas=[];for(const x of variants)for(const y of variants)schemas.push(record([...(x?[field("x",x.required,x.nullable,x.type)]:[]),...(y?[field("y",y.required,y.nullable,y.type)]:[])]));
const domain=[undefined,null,false,true,"","s"];const values=[];for(const x of domain)for(const y of domain)values.push(Object.fromEntries([["x",x],["y",y]].filter(p=>p[1]!==undefined)));
function accepts(s,v){const fs=s.objects[0].fields;return Object.keys(v).every(n=>fs.some(f=>f.name===n))&&fs.every(f=>!Object.hasOwn(v,f.name)?!f.required:v[f.name]===null?f.nullable:typeof v[f.name]===(f.type==="bool"?"boolean":"string"))}
let pairs=0,comparisons=0;
for(const w of schemas)for(const r of schemas){const expected=values.every(v=>{comparisons++;return !accepts(w,v)||accepts(r,v)});if(recordCompatibility(w,r).compatible!==expected)throw Error("compatibility oracle mismatch");pairs++}
console.log({checks:checks.length,pairs,comparisons,schemas:schemas.length,representative_values:values.length});

const fixture=JSON.parse(readFileSync(new URL("../conformance/schema-header-v1.json",import.meta.url),"utf8"));
for(const item of fixture.cases){
  if(item.expected==="accept"){
    eq(parseSchemaHeader(item.source),item.ast);
    eq(formatSchemaHeader(item.source),item.formatted);
  }else if(item.expected==="reject_in_restricted_header_oracle")reject(()=>parseSchemaHeader(item.source));
  else throw Error("unknown fixture outcome");
}
console.log(fixture.cases.length+" restricted header fixtures passed");
