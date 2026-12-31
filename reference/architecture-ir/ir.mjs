export function normalize_ir(input) {
  const fail = m => { throw new Error(m); };
  const dense = (xs,limit) => { if(!Array.isArray(xs)||xs.length>limit||Object.keys(xs).length!==xs.length) fail("invalid array"); for(let i=0;i<xs.length;i++) if(!Object.hasOwn(xs,i)) fail("sparse array"); };
  const record = (x,keys) => { if (!x || typeof x !== "object" || Array.isArray(x) || Object.keys(x).length !== keys.length || keys.some(k=>!Object.hasOwn(x,k))) fail("invalid record"); };
  const id = x => {if(typeof x!=="string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,127}$(?![\s\S])/.test(x)) fail("invalid id");return x;};
  const digest = x => {if(typeof x!=="string" || !/^[a-f0-9]{64}$(?![\s\S])/.test(x)) fail("invalid fingerprint");return x;};
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  record(input,["version","complete","components","edges"]);
  if(input.version!==1 || typeof input.complete!=="boolean") fail("unsupported version/completeness");
  dense(input.components,10000); dense(input.edges,100000);
  const seen=new Set();
  const components=input.components.map(c=>{
    record(c,["id","implementation","contract","state","placement"]);
    const name=id(c.id);
    if(seen.has(name)) fail("duplicate component");seen.add(name);
    return {id:name,implementation:digest(c.implementation),contract:digest(c.contract),state:digest(c.state),placement:digest(c.placement)};
  }).sort((a,b)=>cmp(a.id,b.id));
  const es=new Set();
  const edges=input.edges.map(e=>{
    record(e,["from","to","kind"]);
    if(!seen.has(e.from)||!seen.has(e.to)) fail("unknown endpoint");
    if(!["build","communication","startup"].includes(e.kind)) fail("unsupported edge kind");
    const key=JSON.stringify([e.from,e.to,e.kind]);if(es.has(key)) fail("duplicate edge");es.add(key);
    return {from:e.from,to:e.to,kind:e.kind};
  }).sort((a,b)=>cmp(a.from,b.from)||cmp(a.to,b.to)||cmp(a.kind,b.kind));
  return {version:1,complete:input.complete,components,edges};
}
