import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {bind_architecture_verifier} from '../reference/architecture-verifier/bound-evidence.mjs';
const defaultArchPath=resolve(dirname(fileURLToPath(import.meta.url)),'../reference/architecture-ir/architecture.mjs');
const archArg=(process.argv.length===3&&!process.argv[2].startsWith('-'))?resolve(process.argv[2]):defaultArchPath;
const arch=await import(pathToFileURL(archArg).href);
const {issue,check}=bind_architecture_verifier(arch);
const ids=['A','B','C','D'],digest='a'.repeat(64);
const components=ids.map(id=>({id,implementation:digest,contract:digest,state:digest,placement:digest}));
const pairs=ids.flatMap(from=>ids.filter(to=>from!==to).map(to=>({from,to,kind:'communication'})));
let cases=0,checks=0,paths=0,cuts=0;
const eq=(actual,expected)=>{assert.equal(actual,expected);checks++};
for(let mask=0;mask<2**pairs.length;mask++){
 const edges=pairs.filter((_,i)=>mask&(1<<i));
 const graph={version:1,complete:true,components,edges};
 const input={version:1,architecture_id:'Commerce',graph};
 const changed={...input,graph:{...graph,components:components.map(c=>c.id==='C'?{...c,contract:'b'.repeat(64)}:c)}};
 const reordered={...input,graph:{...graph,components:[...components].reverse(),edges:[...edges].reverse()}};
 for(const excluded of [null,'B']){
  const active=ids.filter(n=>n!==excluded);
  const closure=new Set(edges.filter(e=>e.from!==excluded&&e.to!==excluded).map(e=>e.from+e.to));
  for(const k of active)for(const i of active)for(const j of active)if(closure.has(i+k)&&closure.has(k+j))closure.add(i+j);
  const receipt=issue(input,'A','D',excluded);
  const reachable=closure.has('AD');
  eq(receipt.evidence.kind,reachable?'path':'cut');
  eq(check(input,'A','D',excluded,receipt),true);
  eq(check(reordered,'A','D',excluded,receipt),true);
  eq(check(changed,'A','D',excluded,receipt),false);
  eq(check(input,'A','D',excluded===null?'B':null,receipt),false);
  const bad=reachable?{kind:'path',vertices:receipt.evidence.vertices.slice(0,-1)}:{kind:'cut',vertices:[...receipt.evidence.vertices,'D']};
  eq(check(input,'A','D',excluded,{...receipt,evidence:bad}),false);
  cases++;if(reachable)paths++;else cuts++;
 }
}
const base={version:1,architecture_id:'Commerce',graph:{version:1,complete:true,components,edges:[]}};
const receipt=issue(base,'A','D');
for(const field of ['implementation','contract','state','placement']){
 const changed={...base,graph:{...base.graph,components:components.map(c=>c.id==='C'?{...c,[field]:'b'.repeat(64)}:c)}};
 eq(check(changed,'A','D',null,receipt),false);
}
for(const kind of ['communication','build','startup']){
 const changed={...base,graph:{...base.graph,edges:[{from:'C',to:'D',kind}]}};
 eq(check(changed,'A','D',null,receipt),false);
}
eq(check({...base,architecture_id:'Other'},'A','D',null,receipt),false);
console.log(JSON.stringify({graphs:2**pairs.length,cases,paths,cuts,checks}));
