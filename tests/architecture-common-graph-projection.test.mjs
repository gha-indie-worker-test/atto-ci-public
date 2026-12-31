import {common_graph_projection} from '../reference/architecture-ir/common-graph-projection.mjs';
function test_projection(project,normalize){
 const h="a".repeat(64),c=id=>({id,implementation:h,contract:h,state:h,placement:h});
 const nodes=["A","B","C"],pairs=nodes.flatMap(from=>nodes.filter(to=>from!==to).map(to=>({from,to,kind:"communication"})));
 let count=0;const check=(x,m)=>{if(!x)throw Error(m);count++};
 const env=(edges,components=nodes.map(c))=>({version:1,architecture_id:"Test",graph:{version:1,complete:true,components,edges}});
 for(let m=0;m<64;m++){
  const edges=pairs.filter((_,i)=>m&(1<<i));
  const bindings=edges.map(e=>({from:e.from,to:e.to,protocol:"orders.v1"}));
  const p=project(env(edges),normalize,bindings);
  check(p.extraction==="Incomplete"&&p.source_complete===true&&p.projection_only,"projection elevation");
  check(p.edges.every(e=>edges.some(x=>x.from===p.nodes[e.from]&&x.to===p.nodes[e.to]))&&p.edges.length===edges.length,"edge conservation");
  check(JSON.stringify(p)===JSON.stringify(project(env([...edges].reverse(),nodes.map(c).reverse()),normalize,[...bindings].reverse())),"permutation");
  const reachable=(graph,from,to)=>{const seen=new Set([from]);for(let i=0;i<nodes.length;i++)for(const [a,b] of graph)if(seen.has(a))seen.add(b);return seen.has(to)};
  for(const from of nodes)for(const to of nodes)check(reachable(edges.map(e=>[e.from,e.to]),from,to)===reachable(p.edges.map(e=>[p.nodes[e.from],p.nodes[e.to]]),from,to),"reachability mismatch");
 }
 const e=pairs[0],b={from:e.from,to:e.to,protocol:"x"};
 for(const [x,bs] of [[env([e]),[]],[env([]),[b]],[env([e]),[b,b]],[env([e]),[{...b,protocol:"x\n"}]],[env([{...e,kind:"startup"}]),[]]]){let rejected=false;try{project(x,normalize,bs)}catch{rejected=true}check(rejected,"invalid conversion accepted")}
 const mixed=project(env([e,{...e,kind:"build"}]),normalize,[b]);check(mixed.edges[0].kind==="Data"&&mixed.edges[1].kind==="Build","typed ordering");
 return count;
}
console.log('Common graph projection checks passed:',test_projection((x,_unused,b)=>common_graph_projection(x,b),null));
