import {verify_graph,closed_cut_certificate,check_closed_cut} from './verify.mjs';

function graph(ir,from,to,excluded) {
 // Validate the whole input before any projection; never hide invalid cycles.
 if(!verify_graph(ir,[]).passed)throw Error('invalid architecture');
 const nodes=new Set(ir.components.map(c=>c.id));
 if(!nodes.has(from)||!nodes.has(to)||from===to)throw Error('invalid endpoints');
 if(excluded!==null&&(!nodes.has(excluded)||excluded===from||excluded===to))throw Error('invalid excluded node');
 if(excluded!==null)nodes.delete(excluded);
 const projection={...ir,components:ir.components.filter(c=>nodes.has(c.id)),edges:ir.edges.filter(e=>nodes.has(e.from)&&nodes.has(e.to))};
 return {nodes,projection,edges:projection.edges.filter(e=>e.kind==='communication')};
}

export function make_path_evidence(ir,from,to,excluded=null) {
 const {nodes,projection,edges}=graph(ir,from,to,excluded);
 const cut=closed_cut_certificate(projection,from,to);
 if(cut!==null)return {kind:'cut',vertices:cut.cut};
 const adj=new Map([...nodes].map(n=>[n,[]]));
 for(const e of edges)adj.get(e.from).push(e.to);
 for(const xs of adj.values())xs.sort();
 const parent=new Map([[from,null]]),queue=[from];
 for(let i=0;i<queue.length;i++){
  const n=queue[i];
  if(n===to){const path=[];for(let cur=to;cur!==null;cur=parent.get(cur))path.push(cur);return {kind:'path',vertices:path.reverse()};}
  for(const t of adj.get(n))if(!parent.has(t)){parent.set(t,n);queue.push(t);}
 }
 throw Error('inconsistent reachability result');
}

// Independent certificate predicate: no traversal or call to the generator.
// The caller supplies the same graph, endpoint pair and optional excluded node.
export function check_path_evidence(ir,from,to,excluded,evidence) {
 const {nodes,projection,edges}=graph(ir,from,to,excluded);
 if(!evidence||typeof evidence!=='object'||Array.isArray(evidence)||Object.keys(evidence).length!==2||!Object.hasOwn(evidence,'kind')||!Object.hasOwn(evidence,'vertices'))return false;
 const vs=evidence.vertices;
 if(!Array.isArray(vs)||vs.length===0||vs.length>nodes.size||Object.keys(vs).length!==vs.length)return false;
 for(let i=0;i<vs.length;i++)if(!Object.hasOwn(vs,i)||!nodes.has(vs[i]))return false;
 const set=new Set(vs);
 if(set.size!==vs.length)return false;
 if(evidence.kind==='path'){
  if(vs[0]!==from||vs.at(-1)!==to)return false;
  const edge_set=new Set(edges.map(e=>JSON.stringify([e.from,e.to])));
  for(let i=1;i<vs.length;i++)if(!edge_set.has(JSON.stringify([vs[i-1],vs[i]])))return false;
  return true;
 }
 if(evidence.kind==='cut')return check_closed_cut(projection,{source:from,target:to,cut:vs});
 return false;
}
