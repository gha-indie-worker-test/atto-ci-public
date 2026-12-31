import { projectTypeSpec } from "../reference/schema-typespec-projection-v1.mjs";

function exerciseProjection(projectTypeSpec){
  let checks=0;const ok=v=>{if(!v)throw Error("check "+checks);checks++};const reject=f=>{let x=false;try{f()}catch{x=true}ok(x)};
  const copy=x=>JSON.parse(JSON.stringify(x));
  const field=(id,name,type,required,nullable)=>({id,name,type,required,nullable});
  const schema=fields=>({schema:"atto.schema-ir.scalar.v1",profile:"data",objects:[{id:"user_id",name:"user",kind:"record",fields}]});
  const fs=[field("f2","model","bool",false,true),field("f1","id","i64",true,false),field("f3","name","string",true,true),field("f4","payload","bytes",false,false)];
  const s=schema(fs);
  reject(()=>projectTypeSpec(s));reject(()=>projectTypeSpec(s,"strict"));reject(()=>projectTypeSpec(s,"unknown"));
  const out=projectTypeSpec(s,"projection");
  ok(out.source==='model AttoSchema_user {\n  "id": int64;\n  "model"?: boolean | null;\n  "name": string | null;\n  "payload"?: bytes;\n}\n');
  ok(out.status==="projection"&&out.qualification==="NOT_EXECUTED");
  ok(out.losses.includes("closed_record_wire_admission_not_enforced")&&out.losses.includes("emitter_wire_encoding_not_qualified"));
  ok(out.identity.object_id==="user_id"&&out.identity.fields[1].id==="f2");
  ok(JSON.stringify(out)===JSON.stringify(projectTypeSpec(schema([...fs].reverse()),"projection")));
  const db=copy(s);db.profile="sqlite";db.objects[0].kind="table";db.objects[0].fields.forEach(f=>f.required=true);reject(()=>projectTypeSpec(db,"projection"));
  const multi=copy(s);multi.objects.push({...multi.objects[0],id:"other",name:"other"});reject(()=>projectTypeSpec(multi,"projection"));
  reject(()=>projectTypeSpec({...s,contracts:[]},"projection"));
  reject(()=>projectTypeSpec(schema([field("x","x;\nimport","string",true,false)]),"projection"));
  for(const type of ["bool","string","i64","bytes"])for(const required of [false,true])for(const nullable of [false,true]){
    const output=projectTypeSpec(schema([field("x","x",type,required,nullable)]),"projection");
    const spelling={bool:"boolean",string:"string",i64:"int64",bytes:"bytes"}[type];
    ok(output.source===`model AttoSchema_user {\n  "x"${required?"":"?"}: ${spelling}${nullable?" | null":""};\n}\n`);
  }
  ok(projectTypeSpec(schema([]),"projection").source==="model AttoSchema_user {\n}\n");
  return checks;
}
console.log(exerciseProjection(projectTypeSpec)+" TypeSpec projection checks passed");
