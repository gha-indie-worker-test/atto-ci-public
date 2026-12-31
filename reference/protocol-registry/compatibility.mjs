export function compatibility(writer,reader,unknown_fields="ignore") {
 if(unknown_fields!=="ignore"&&unknown_fields!=="reject")throw Error("unsupported unknown field policy");
 const validate=s=>{
  if(!s||s.version!==1||!Array.isArray(s.fields)||Object.keys(s).length!==2||!Object.hasOwn(s,"version")||!Object.hasOwn(s,"fields")||s.fields.length>10000||Object.keys(s.fields).length!==s.fields.length)throw Error("unsupported schema");
  const out=new Map();
  for(let i=0;i<s.fields.length;i++){
   if(!Object.hasOwn(s.fields,i))throw Error("sparse fields");
   const f=s.fields[i];
   if(!f||Object.keys(f).length!==3||!["name","type","required"].every(k=>Object.hasOwn(f,k))||typeof f.name!=="string"||!/^[a-z][a-z0-9_]{0,127}$(?![\s\S])/.test(f.name)||!["bool","i64","string","bytes"].includes(f.type)||typeof f.required!=="boolean"||out.has(f.name))throw Error("invalid field");
   out.set(f.name,f);
  }return out;
 };
 const w=validate(writer),r=validate(reader),reasons=[];
 for(const [name,f] of r){
  const from=w.get(name);
  if(f.required&&(!from||!from.required))reasons.push({field:name,reason:"required_field_not_guaranteed"});
  if(from&&from.type!==f.type)reasons.push({field:name,reason:"type_mismatch"});
 }
 if(unknown_fields==="reject")for(const name of w.keys())if(!r.has(name))reasons.push({field:name,reason:"unknown_writer_field"});
 return {compatible:reasons.length===0,reasons:reasons.sort((a,b)=>a.field<b.field?-1:a.field>b.field?1:a.reason<b.reason?-1:a.reason>b.reason?1:0)};
}
