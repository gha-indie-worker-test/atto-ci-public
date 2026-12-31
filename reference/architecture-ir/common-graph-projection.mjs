import {normalize_architecture} from './architecture.mjs';
function common_graph_projection(envelope, protocol_bindings) {
 const a=normalize_architecture(envelope);
 const fail=m=>{throw Error(m)};
 const dense=(xs,max)=>{if(!Array.isArray(xs)||xs.length>max||Object.keys(xs).length!==xs.length)fail("invalid bindings");for(let i=0;i<xs.length;i++)if(!Object.hasOwn(xs,i))fail("sparse bindings")};
 if(a.graph.components.length>4096||a.graph.edges.length>65536)fail("Rust graph bounds exceeded");
 dense(protocol_bindings,65536);
 const nodes=a.graph.components.map(c=>c.id),indices=new Map(nodes.map((n,i)=>[n,i]));
 const key=(from,to)=>JSON.stringify([from,to]);
 const protocols=new Map();
 for(const b of protocol_bindings){
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).length!==3||!["from","to","protocol"].every(k=>Object.hasOwn(b,k))||!indices.has(b.from)||!indices.has(b.to)||typeof b.protocol!=="string"||!/^[A-Za-z0-9_.:/-]{1,128}$(?![\s\S])/.test(b.protocol))fail("invalid protocol binding");
  const k=key(b.from,b.to);if(protocols.has(k))fail("duplicate protocol binding");protocols.set(k,b.protocol);
 }
 const edges=[];
 for(const e of a.graph.edges){
  if(e.kind==="startup")fail("startup is not rollout");
  if(e.kind==="build"){edges.push({from:indices.get(e.from),to:indices.get(e.to),kind:"Build",protocol:null});continue}
  if(e.kind!=="communication")fail("unsupported edge");
  const k=key(e.from,e.to);if(!protocols.has(k))fail("missing protocol binding");
  edges.push({from:indices.get(e.from),to:indices.get(e.to),kind:"Data",protocol:protocols.get(k)});protocols.delete(k);
 }
 if(protocols.size)fail("unused protocol binding");
 const rank={Data:0,Build:1};
 edges.sort((a,b)=>a.from-b.from||a.to-b.to||rank[a.kind]-rank[b.kind]);
 return {architecture_id:a.architecture_id,nodes,edges,extraction:"Incomplete",source_complete:a.graph.complete,projection_only:true};
}
export {common_graph_projection};
