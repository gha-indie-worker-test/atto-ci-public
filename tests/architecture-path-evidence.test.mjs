import {make_path_evidence,check_path_evidence} from '../reference/architecture-verifier/path-evidence.mjs';
const ids=['A','B','C','D'],components=ids.map(id=>({id}));
const pairs=ids.flatMap(from=>ids.filter(to=>to!==from).map(to=>({from,to,kind:'communication'})));
let count=0;
const check=(ok,msg)=>{if(!ok)throw Error(msg);count++};
for(let mask=0;mask<2**pairs.length;mask++){
 const edges=pairs.filter((_,i)=>mask&(1<<i)),ir={version:1,complete:true,components,edges};
 for(const excluded of [null,'B']){
  const active=ids.filter(n=>n!==excluded),reach=new Set(edges.filter(e=>e.from!==excluded&&e.to!==excluded).map(e=>e.from+e.to));
  for(const k of active)for(const a of active)for(const b of active)if(reach.has(a+k)&&reach.has(k+b))reach.add(a+b);
  const evidence=make_path_evidence(ir,'A','D',excluded);
  check((evidence.kind==='path')===reach.has('AD'),'oracle disagrees');
  check(check_path_evidence(ir,'A','D',excluded,evidence),'generated certificate rejected');
  const mutated=evidence.kind==='path'?{kind:'path',vertices:evidence.vertices.slice(0,-1)}:{kind:'cut',vertices:[...evidence.vertices,'D']};
  check(!check_path_evidence(ir,'A','D',excluded,mutated),'mutant accepted');
  const permuted={...ir,components:[...components].reverse(),edges:[...edges].reverse()};
  check(JSON.stringify(make_path_evidence(permuted,'A','D',excluded))===JSON.stringify(evidence),'nondeterministic certificate');
 }
}
const simple={version:1,complete:true,components,edges:[{from:'A',to:'B',kind:'communication'},{from:'B',to:'D',kind:'communication'}]};
for(const bad of [{kind:'path',vertices:['A','D']},{kind:'cut',vertices:['A']},{kind:'path',vertices:['A','B','B','D']},{kind:'path',vertices:new Array(2)},{kind:'cut',vertices:['A','B','D']},{kind:'unknown',vertices:['A']},{kind:'path',vertices:['A','B','D'],extra:true}])check(!check_path_evidence(simple,'A','D',null,bad),'malformed witness accepted');
check(!check_path_evidence(simple,'A','D','B',{kind:'path',vertices:['A','B','D']}),'excluded vertex accepted');
let rejected=false;try{make_path_evidence({...simple,complete:false},'A','D')}catch{rejected=true}check(rejected,'incomplete graph accepted');
let cycleRejected=false;try{make_path_evidence({...simple,edges:[...simple.edges,{from:'A',to:'B',kind:'build'},{from:'B',to:'A',kind:'build'}]},'A','D','B')}catch{cycleRejected=true}check(cycleRejected,'excluded node must not hide invalid build cycle');
console.log('Path certificate assertions passed:',count);
