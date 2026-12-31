export function verify_graph(ir, claims) {
 const dense=(xs,max)=>{if(!Array.isArray(xs)||xs.length>max||Object.keys(xs).length!==xs.length)throw Error("invalid array");for(let i=0;i<xs.length;i++)if(!Object.hasOwn(xs,i))throw Error("sparse array")};
 if(!ir||!Object.hasOwn(ir,"complete")||!Object.hasOwn(ir,"version")||!Object.hasOwn(ir,"components")||!Object.hasOwn(ir,"edges"))throw Error("invalid graph");
 dense(ir.components,10000);dense(ir.edges,100000);dense(claims,10000);
 const nodes=new Set(ir.components.map(c=>{if(!c||!Object.hasOwn(c,"id")||typeof c.id!=="string"||!/^[A-Za-z][A-Za-z0-9_.-]{0,127}$(?![\s\S])/.test(c.id))throw Error("invalid node");return c.id}));
 if(ir.version!==1||ir.complete!==true)throw Error("incomplete or unsupported IR");
 if(nodes.size!==ir.components.length)throw Error("duplicate node");
 const graphs=new Map(["build","startup","communication"].map(k=>[k,new Map([...nodes].map(n=>[n,[]]))]));
 const edges=new Set();
 for(const e of ir.edges){if(!e||Object.keys(e).length!==3||!["from","to","kind"].every(k=>Object.hasOwn(e,k))||!nodes.has(e.from)||!nodes.has(e.to)||!graphs.has(e.kind))throw Error("invalid edge");const key=JSON.stringify([e.from,e.to,e.kind]);if(edges.has(key))throw Error("duplicate edge");edges.add(key);graphs.get(e.kind).get(e.from).push(e.to)}
 const reach=(g,a,b,skip=null)=>{
  if(a===skip||b===skip)return false;
  const visited=new Set([a]),queue=[a];
  for(let i=0;i<queue.length;i++){const n=queue[i];for(const t of g.get(n)){if(t===skip)continue;if(t===b)return true;if(!visited.has(t)){visited.add(t);queue.push(t)}}}return false;
 };
 const cycle=g=>{const degree=new Map([...nodes].map(n=>[n,0]));for(const a of g.values())for(const b of a)degree.set(b,degree.get(b)+1);const q=[...nodes].filter(n=>degree.get(n)===0);for(let i=0;i<q.length;i++)for(const b of g.get(q[i])){degree.set(b,degree.get(b)-1);if(degree.get(b)===0)q.push(b)}return q.length!==nodes.size};
 const diagnostics=[];
 for(const kind of ["build","startup"])if(cycle(graphs.get(kind)))diagnostics.push({kind:"cycle",graph:kind});
 const g=graphs.get("communication");
 for(const c of claims){
  if(!c||!nodes.has(c.from)||!nodes.has(c.to)||c.from===c.to)throw Error("invalid claim endpoints");
  const keys=c.kind==="only_through"?["kind","from","to","via"]:["kind","from","to"];
  if(Object.keys(c).length!==keys.length||keys.some(k=>!Object.hasOwn(c,k)))throw Error("invalid claim fields");
  const path=reach(g,c.from,c.to);
  let ok;
  if(c.kind==="require_path")ok=path;
  else if(c.kind==="forbid_path")ok=!path;
  else if(c.kind==="only_through"){if(!nodes.has(c.via)||c.via===c.from||c.via===c.to)throw Error("invalid intermediary");ok=path&&!reach(g,c.from,c.to,c.via)}
  else throw Error("unsupported claim");
  if(!ok)diagnostics.push({kind:"claim_failed",claim:c});
 }
 return {passed:diagnostics.length===0,diagnostics};
}

export function closed_cut_certificate(ir,source,target) {
 if(!verify_graph(ir,[]).passed)throw Error("invalid architecture");
 const ids=new Set(ir.components.map(c=>c.id));
 if(!ids.has(source)||!ids.has(target)||source===target)throw Error("invalid endpoints");
 const adj=new Map([...ids].map(id=>[id,[]]));
 for(const e of ir.edges)if(e.kind==="communication")adj.get(e.from).push(e.to);
 const cut=new Set([source]),queue=[source];
 for(let i=0;i<queue.length;i++)for(const next of adj.get(queue[i])){
   if(next===target)return null;
   if(!cut.has(next)){cut.add(next);queue.push(next)}
 }
 return {source,target,cut:[...cut].sort()};
}
export function check_closed_cut(ir,certificate) {
 if(!verify_graph(ir,[]).passed)return false;
 if(!certificate||Object.keys(certificate).length!==3||!["source","target","cut"].every(k=>Object.hasOwn(certificate,k)))return false;
 const {source,target,cut}=certificate;
 const ids=new Set(ir.components.map(c=>c.id));
 if(source===target||!ids.has(source)||!ids.has(target)||!Array.isArray(cut)||cut.length>ids.size||Object.keys(cut).length!==cut.length)return false;
 const chosen=new Set();
 for(let i=0;i<cut.length;i++){if(!Object.hasOwn(cut,i)||!ids.has(cut[i])||chosen.has(cut[i]))return false;chosen.add(cut[i])}
 if(!chosen.has(source)||chosen.has(target))return false;
 for(const e of ir.edges)if(e.kind==="communication"&&chosen.has(e.from)&&!chosen.has(e.to))return false;
 return true;
}
