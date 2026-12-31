// Restricted parsed-object host reference; no DB, file, network or SQL execution.
export function normalizeSchema(input) {
  const fail=m=>{throw new Error(m)};
  const exact=(o,ks)=>{if(o===null||typeof o!=="object"||Array.isArray(o)||Object.keys(o).length!==ks.length||!ks.every(k=>Object.hasOwn(o,k)))fail("invalid shape")};
  const id=x=>{if(typeof x!=="string"||!/^[a-z][a-z0-9_]{0,63}$/.test(x))fail("invalid identifier");return x};
  const arr=(x,max)=>{if(!Array.isArray(x)||x.length>max)fail("invalid array or limit");return x};
  const unique=(xs,key)=>{if(new Set(xs.map(x=>x[key])).size!==xs.length)fail("duplicate "+key)};
  const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
  exact(input,["schema","profile","objects"]);
  if(input.schema!=="atto.schema-ir.scalar.v1"||!["data","postgres","sqlite","mongodb"].includes(input.profile))fail("unsupported profile");
  let total=0;
  const objects=arr(input.objects,256).map(o=>{
    exact(o,["id","name","kind","fields"]);
    const expected=input.profile==="data"?"record":input.profile==="mongodb"?"collection":"table";
    if(o.kind!==expected)fail("unsupported object kind");
    const fields=arr(o.fields,256).map(f=>{
      exact(f,["id","name","type","required","nullable"]);
      if(++total>4096)fail("field budget");
      if(!["bool","i64","string","bytes"].includes(f.type))fail("unsupported field type");
      if(typeof f.required!=="boolean"||typeof f.nullable!=="boolean")fail("invalid presence");
      if(expected==="table"&&!f.required)fail("SQL column cannot be absent");
      return {id:id(f.id),name:id(f.name),type:f.type,required:f.required,nullable:f.nullable};
    }).sort(order);
    unique(fields,"id");unique(fields,"name");
    return {id:id(o.id),name:id(o.name),kind:o.kind,fields};
  }).sort(order);
  unique(objects,"id");unique(objects,"name");
  return {schema:input.schema,profile:input.profile,objects};
}

function canonicalJson(value){
  if(Array.isArray(value))return value.map(canonicalJson);
  if(value!==null&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonicalJson(value[k])]));
  return value;
}
export function canonicalSchema(input){return JSON.stringify(canonicalJson(normalizeSchema(input)))}

export function reconcileSchema(baseline,actual,desired) {
  const b=normalizeSchema(baseline),a=normalizeSchema(actual),d=normalizeSchema(desired);
  const fail=m=>{throw new Error(m)};
  if(b.profile!==a.profile||a.profile!==d.profile||a.profile==="data")fail("unsupported migration profile");
  if(canonicalSchema(b)!==canonicalSchema(a))fail("unexpected drift");
  const byId=xs=>new Map(xs.map(x=>[x.id,x]));
  const old=byId(a.objects),next=byId(d.objects),ops=[];
  for(const o of a.objects)if(!next.has(o.id))fail("object removal requires evolution");
  for(const n of d.objects){
    const o=old.get(n.id);
    if(!o){
      if(a.objects.some(x=>x.name===n.name))fail("object identity collision");
      ops.push({kind:"create_object",object:n});continue;
    }
    if(o.name!==n.name){
      if(a.objects.some(x=>x.name===n.name))fail("object rename collision");
      ops.push({kind:"rename_object",id:n.id,from:o.name,to:n.name});
    }
    const of=byId(o.fields),nf=byId(n.fields);
    for(const f of o.fields)if(!nf.has(f.id))fail("field removal requires evolution");
    for(const f of n.fields){
      const p=of.get(f.id);
      if(!p){
        if(o.fields.some(x=>x.name===f.name))fail("field identity collision");
        if(n.kind==="table"?!f.nullable:f.required)fail("new field requires backfill");
        ops.push({kind:"add_field",object_id:n.id,field:f});continue;
      }
      if(p.type!==f.type||p.required!==f.required||p.nullable!==f.nullable)fail("field change requires evolution");
      if(p.name!==f.name){
        if(o.fields.some(x=>x.name===f.name))fail("field rename collision");
        ops.push({kind:"rename_field",object_id:n.id,id:f.id,from:p.name,to:f.name});
      }
    }
  }
  return {schema:"atto.schema-plan.abstract.v1",profile:a.profile,baseline:canonicalSchema(b),actual:canonicalSchema(a),desired:canonicalSchema(d),operations:ops};
}
