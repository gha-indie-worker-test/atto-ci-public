import {createHash} from 'node:crypto';
export function normalize_architecture_v2(x) {
 const fail=m=>{throw Error(m)};
 const rec=(v,keys)=>{if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail("invalid record")};
 const dense=(v,n)=>{if(!Array.isArray(v)||v.length>n||Object.keys(v).length!==v.length)fail("invalid array");for(let i=0;i<v.length;i++)if(!Object.hasOwn(v,i))fail("sparse array")};
 const id=v=>{if(typeof v!=="string"||!/^[A-Za-z][A-Za-z0-9_.-]{0,127}$(?![\s\S])/.test(v))fail("invalid architecture or component id");return v};
 const protocol=v=>{if(typeof v!=="string"||!/^[A-Za-z0-9_.:/-]{1,128}$(?![\s\S])/.test(v))fail("invalid protocol id");return v};
 const digest=v=>{if(v!==null&&(typeof v!=="string"||!/^[a-f0-9]{64}$(?![\s\S])/.test(v)))fail("invalid fingerprint");return v};
 const cmp=(a,b)=>a<b?-1:a>b?1:0;
 rec(x,["version","architecture_id","extraction","components","edges"]);
 if(x.version!==2||!["complete","incomplete","unknown"].includes(x.extraction))fail("unsupported version or extraction");
 const architecture_id=id(x.architecture_id);
 dense(x.components,4096);dense(x.edges,65536);
 const nodes=new Set();
 const components=x.components.map(c=>{
  rec(c,["id","implementation","contract","state","placement"]);
  const name=id(c.id);if(nodes.has(name))fail("duplicate component");nodes.add(name);
  const normalized={id:name,implementation:digest(c.implementation),contract:digest(c.contract),state:digest(c.state),placement:digest(c.placement)};
  if(x.extraction==="complete"&&Object.values(normalized).some(v=>v===null))fail("complete graph has unknown fingerprint");
  return normalized;
 }).sort((a,b)=>cmp(a.id,b.id));
 const seen=new Set();
 const edges=x.edges.map(e=>{
  rec(e,["from","to","kind","protocol"]);
  if(!nodes.has(e.from)||!nodes.has(e.to)||!["data","build","startup","rollout"].includes(e.kind))fail("invalid edge");
  let p=null;
  if(e.kind==="data"){p=e.protocol===null&&x.extraction!=="complete"?null:protocol(e.protocol);}
  else if(e.protocol!==null)fail("protocol only valid on DATA edges");
  const k=JSON.stringify([e.from,e.to,e.kind,p]);if(seen.has(k))fail("duplicate edge");seen.add(k);
  return {from:e.from,to:e.to,kind:e.kind,protocol:p};
 }).sort((a,b)=>cmp(a.from,b.from)||cmp(a.to,b.to)||cmp(a.kind,b.kind)||cmp(a.protocol??"",b.protocol??""));
 return {version:2,architecture_id,extraction:x.extraction,components,edges};
}
export function canonical_architecture_v2_bytes(x){return Buffer.from(JSON.stringify(normalize_architecture_v2(x)), 'utf8');}
export function architecture_v2_fingerprint(x){return createHash('sha256').update('atto-arch-envelope-v2\0','utf8').update(canonical_architecture_v2_bytes(x)).digest('hex');}
