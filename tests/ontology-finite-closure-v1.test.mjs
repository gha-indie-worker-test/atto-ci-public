// Independent ground-substitution host oracle for tiny fixture data only.
// No compiler, guest, resource bound, or authority claim.
import { readFileSync } from 'node:fs';
function reference(input,maxFacts=1000){
  const key=x=>JSON.stringify(x),vars=x=>typeof x==="string"&&x.startsWith("?");
  const types=new Map(input.constants),sigs=new Map(input.relations);
  if(types.size!==input.constants.length||sigs.size!==input.relations.length)return {status:"invalid"};
  const check=(a,env,head=false,ground=false)=>{
    const sig=sigs.get(a[0]);
    if(!sig||a.length!==sig.length+1)return false;
    for(let i=1;i<a.length;i++){
      const x=a[i],t=sig[i-1];
      if(vars(x)&&!ground){
        if(env.has(x)){if(env.get(x)!==t)return false;}
        else if(head)return false;else env.set(x,t);
      }else if(types.get(x)!==t)return false;
    }
    return true;
  };
  for(const f of input.facts)if(!check(f,new Map(),false,true))return {status:"invalid"};
  const substitutions=[];
  for(const r of input.rules){
    const env=new Map();
    if(!r.body.every(a=>check(a,env))||!check(r.head,env,true))return {status:"invalid"};
    let combos=[new Map()];
    for(const [v,t] of env)combos=combos.flatMap(c=>[...types].filter(x=>x[1]===t).map(([x])=>new Map([...c,[v,x]])));
    const ground=(a,c)=>a.map(x=>vars(x)?c.get(x):x);
    for(const c of combos)substitutions.push({head:key(ground(r.head,c)),body:r.body.map(a=>key(ground(a,c)))});
  }
  const facts=new Set(input.facts.map(key));
  if(facts.size>maxFacts)return {status:"indeterminate"};
  let changed;
  do{
    changed=false;
    for(const r of substitutions)if(r.body.every(x=>facts.has(x))&&!facts.has(r.head)){
      if(facts.size===maxFacts)return {status:"indeterminate"};
      facts.add(r.head);changed=true;
    }
  }while(changed);
  return {status:"complete",facts:[...facts].sort().map(x=>JSON.parse(x))};
}
function verify(data,reference){
  if(data.status!=="NOT_EXECUTED"||data.profiles.length!==14||new Set(data.profiles.map(p=>p.repository)).size!==14||!data.profiles.every(p=>p.status==="NOT_EXECUTED"))throw Error("unsupported evidence promotion");
  if(data.cases.length!==12||new Set(data.cases.map(c=>c.id)).size!==12)throw Error("case registry");
  for(const c of data.cases){
    const actual=reference(c.input,c.maxFacts);
    if(JSON.stringify(actual)!==JSON.stringify(c.expected))throw Error(c.id+": "+JSON.stringify(actual));
  }
  return {cases:data.cases.length,profiles:data.profiles.length};
}
const data=JSON.parse(readFileSync(new URL('../contracts/ontology-finite-closure-v1.json',import.meta.url),'utf8'));
console.log(JSON.stringify(verify(data,reference)));
