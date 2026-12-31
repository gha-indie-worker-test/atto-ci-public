import { normalizeSchema } from "./schema-ir-scalar-v1.mjs";

// Source projection only; no TypeSpec compiler or emitter invocation.
export function projectTypeSpec(input, mode="strict"){
  if(mode!=="strict"&&mode!=="projection")throw Error("unknown export mode");
  const ir=normalizeSchema(input);
  if(ir.profile!=="data"||ir.objects.length!==1)throw Error("unsupported TypeSpec projection");
  const losses=["closed_record_wire_admission_not_enforced","emitter_wire_encoding_not_qualified"];
  if(mode==="strict")throw Error("exact TypeSpec equivalence not established");
  const o=ir.objects[0],model="AttoSchema_"+o.name;
  const scalar={bool:"boolean",string:"string",i64:"int64",bytes:"bytes"};
  const source="model "+model+" {\n"+o.fields.map(f=>"  "+JSON.stringify(f.name)+(f.required?"":"?")+": "+scalar[f.type]+(f.nullable?" | null":"")+";\n").join("")+"}\n";
  return {source,identity:{model,object_id:o.id,object_name:o.name,fields:o.fields.map(f=>({id:f.id,name:f.name}))},status:"projection",losses,qualification:"NOT_EXECUTED"};
}
