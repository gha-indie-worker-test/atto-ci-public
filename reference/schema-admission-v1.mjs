import { normalizeSchema, canonicalSchema } from "./schema-ir-scalar-v1.mjs";

export function decodeCanonicalSchema(text){
  // Canonical ASCII subset: no whitespace, escapes, alternate key order, or duplicate keys.
  // Byte ingress is the caller's responsibility; this is a string-level gate.
  if(typeof text!=="string"||text.length>1048576||!/^[\x20-\x7e]+$/.test(text))throw Error("invalid canonical wire text");
  let parsed;
  try{parsed=JSON.parse(text)}catch{throw Error("invalid JSON")}
  const normalized=normalizeSchema(parsed);
  if(canonicalSchema(normalized)!==text)throw Error("noncanonical schema wire text");
  return normalized;
}

export function parseSchemaHeader(source){
  if(typeof source!=="string"||source.length>4096||!/^[\x09\x0a\x0d\x20-\x7e]+$/.test(source))throw Error("invalid header source");
  const ts=[];let pos=0;
  while(pos<source.length){
    const m=/^[ \t\r\n]+|^[A-Za-z_][A-Za-z0-9_]*|^,/.exec(source.slice(pos));
    if(!m)throw Error("invalid token at "+pos);
    if(!/^[ \t\r\n]/.test(m[0]))ts.push({value:m[0],offset:pos});
    pos+=m[0].length;
    if(ts.length>256)throw Error("header token limit");
  }
  let i=0;
  const peek=()=>ts[i]?.value;
  const fail=m=>{throw Error(m+" at "+(ts[i]?.offset??source.length))};
  const eat=x=>{if(peek()!==x)fail("expected "+x);i++};
  const reserved=new Set(["define","pub","schema","extends","implements","conforms","as","end","contract","class","struct","actor","interface","trait"]);
  const name=()=>{const s=peek();if(!s||!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(s)||reserved.has(s))fail("expected simple name");i++;return s};
  eat("define");const pub=peek()==="pub";if(pub)i++;
  eat("schema");const schema=name();
  const clauses={extends:[],implements:[],conforms:[]};const seen=new Set();
  while(peek()!=="as"){
    const k=peek();if(!Object.hasOwn(clauses,k)||seen.has(k))fail("unknown or duplicate clause");
    seen.add(k);i++;
    clauses[k].push(name());
    while(peek()===","){
      if(k==="extends")fail("multiple bases");
      i++;clauses[k].push(name());
    }
    if(new Set(clauses[k]).size!==clauses[k].length)fail("duplicate name");
  }
  eat("as");if(i!==ts.length)fail("header must end at as");
  return {name:schema,pub,extends:clauses.extends[0]??null,implements:clauses.implements,conforms:clauses.conforms};
}

export function formatSchemaHeader(source){
  const x=parseSchemaHeader(source);
  return ["define",...(x.pub?["pub"]:[]),"schema",x.name,...(x.extends?["extends",x.extends]:[]),...(x.implements.length?["implements",x.implements.join(", ")]:[]),...(x.conforms.length?["conforms",x.conforms.join(", ")]:[]),"as"].join(" ");
}

export function recordCompatibility(writer,reader){
  const w=normalizeSchema(writer),r=normalizeSchema(reader);
  if(w.profile!=="data"||r.profile!=="data"||w.objects.length!==1||r.objects.length!==1)throw Error("only single closed record profiles");
  // Compatibility of accepted wire values, not nominal identity or migrations.
  const wf=new Map(w.objects[0].fields.map(f=>[f.name,f])),rf=new Map(r.objects[0].fields.map(f=>[f.name,f]));
  const issues=[];
  for(const [n,f] of wf){
    const t=rf.get(n);
    if(!t){issues.push({field:n,reason:"writer_may_emit_unknown_field"});continue}
    if(f.type!==t.type)issues.push({field:n,reason:"type_mismatch"});
    if(f.nullable&&!t.nullable)issues.push({field:n,reason:"reader_disallows_null"});
    if(!f.required&&t.required)issues.push({field:n,reason:"reader_requires_field"});
  }
  for(const [n,f] of rf)if(f.required&&!wf.has(n))issues.push({field:n,reason:"reader_requires_missing_field"});
  return {compatible:issues.length===0,issues};
}
