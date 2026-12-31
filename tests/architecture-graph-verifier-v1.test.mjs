import {verify_graph} from '../reference/architecture-verifier/verify.mjs';
function test_graph(verify) {
 const nodes=["A","B","C","D"];const components=nodes.map(id=>({id}));const pairs=nodes.flatMap(a=>nodes.filter(b=>b!==a).map(b=>[a,b]));
 let count=0;
 const check=(ok,msg)=>{if(!ok)throw Error(msg);count++};
 for(let mask=0;mask<2**pairs.length;mask++){
  const edges=pairs.filter((_,i)=>mask&(1<<i)).map(([from,to])=>({from,to,kind:"communication"}));
  const ir={version:1,complete:true,components,edges};
  const oracle=(skip=null)=>{const active=nodes.filter(n=>n!==skip);const paths=new Set(edges.filter(e=>e.from!==skip&&e.to!==skip).map(e=>e.from+e.to));for(const k of active)for(const a of active)for(const b of active)if(paths.has(a+k)&&paths.has(k+b))paths.add(a+b);return paths.has("AD")};
  const path=oracle(),via=path&&!oracle("B");
  for(const [kind,expected] of [["require_path",path],["forbid_path",!path],["only_through",via]])check(verify(ir,[{kind,from:"A",to:"D",...(kind==="only_through"?{via:"B"}:{})}]).passed===expected,"reachability oracle mismatch");
 }
 const ir={version:1,complete:true,components,edges:[]};
 for(const kind of ["build","startup","communication"]){const graph={...ir,edges:[{from:"A",to:"B",kind},{from:"B",to:"A",kind}]};check(verify(graph,[]).passed===(kind==="communication"),"cycle semantics")}
 for(const bad of [{...ir,complete:false},{...ir,edges:[{from:"A",to:"Z",kind:"build"}]},{...ir,edges:[{from:"A",to:"B",kind:"invalid"}]}]){let rejected=false;try{verify(bad,[])}catch{rejected=true}check(rejected,"invalid graph accepted")}
 for(const bad of [{...ir,components:[{id:"A\n"}]},{...ir,components:new Array(2)},{...ir,edges:new Array(1)},{...ir,edges:[{from:"A",to:"B",kind:"build"},{from:"A",to:"B",kind:"build"}]},{...ir,edges:[Object.assign(Object.create({kind:"build"}),{from:"A",to:"B",extra:1})]}]){let rejected=false;try{verify(bad,[])}catch{rejected=true}check(rejected,"malformed graph accepted")}
 for(const bad of [new Array(1),Object.assign([],{extra:1}),[{kind:"only_through",from:"A",to:"D",via:"A"}]]){let rejected=false;try{verify(ir,bad)}catch{rejected=true}check(rejected,"malformed claims accepted")}
 return count;
}
console.log('Verifier checks passed:',test_graph(verify_graph));
