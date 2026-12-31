import { normalizeSchema } from "./schema-ir-scalar-v1.mjs";

export function importJsonSchema(document,identity){
  const exact=(o,keys)=>{if(o===null||typeof o!=="object"||Array.isArray(o)||Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw Error("unsupported JSON Schema shape or keyword")};
  exact(document,["$schema","type","additionalProperties","properties","required"]);
  if(document.$schema!=="https://json-schema.org/draft/2020-12/schema"||document.type!=="object"||document.additionalProperties!==false)throw Error("unsupported JSON Schema profile");
  if(!document.properties||typeof document.properties!=="object"||Array.isArray(document.properties))throw Error("invalid properties");
  const names=Object.keys(document.properties);
  if(names.length>256||!Array.isArray(document.required)||document.required.length>names.length||new Set(document.required).size!==document.required.length||document.required.some(n=>typeof n!=="string"||!Object.hasOwn(document.properties,n)))throw Error("invalid required properties");
  exact(identity,["id","name","fields"]);exact(identity.fields,names);
  const required=new Set(document.required);
  const fields=names.map(name=>{
    const p=document.properties[name];exact(p,["type"]);
    const nullable=Array.isArray(p.type);
    if(nullable&&(p.type.length!==2||!p.type.includes("null")||new Set(p.type).size!==2))throw Error("unsupported union");
    const scalar=nullable?p.type.find(t=>t!=="null"):p.type;
    if(scalar!=="string"&&scalar!=="boolean")throw Error("unsupported scalar");
    return {id:identity.fields[name],name,type:scalar==="boolean"?"bool":"string",required:required.has(name),nullable};
  });
  return normalizeSchema({schema:"atto.schema-ir.scalar.v1",profile:"data",objects:[{id:identity.id,name:identity.name,kind:"record",fields}]});
}

export function exportJsonSchema(input){
  const schema=normalizeSchema(input);
  if(schema.profile!=="data"||schema.objects.length!==1)throw Error("unsupported projection; cannot discard database semantics");
  const o=schema.objects[0];
  const properties=Object.fromEntries(o.fields.map(f=>{
    if(f.type!=="string"&&f.type!=="bool")throw Error("unsupported scalar projection");
    const t=f.type==="bool"?"boolean":"string";
    return [f.name,{type:f.nullable?[t,"null"]:t}];
  }));
  return {document:{$schema:"https://json-schema.org/draft/2020-12/schema",type:"object",additionalProperties:false,properties,required:o.fields.filter(f=>f.required).map(f=>f.name)},identity:{id:o.id,name:o.name,fields:Object.fromEntries(o.fields.map(f=>[f.name,f.id]))}};
}
