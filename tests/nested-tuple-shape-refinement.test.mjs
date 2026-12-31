// HOST ONLY: independent recursive tuple matching vs shape-aware projection plan.
import assert from 'node:assert/strict';
import test from 'node:test';
const leaves=[0,1,false,true];
const vals=[...leaves,[],...leaves.map(x=>[x]),...leaves.flatMap(x=>leaves.map(y=>[x,y]))];
const subjects=[[],...vals.map(x=>[x]),...vals.flatMap(x=>vals.map(y=>[x,y]))];
const atoms=["_","int","bool","0","false","capture-int","capture-bool"];
const inner=[...atoms,[],["int"],["bool"],["capture-int"],["capture-bool"],["int","bool"],["bool","int"],["_","_"],["0","false"]];
const patterns=[[],...inner.map(x=>[x]),...inner.flatMap(x=>inner.map(y=>[x,y]))];
function direct(p,v,path=[],cap=[]){
  if(Array.isArray(p)){
    if(!Array.isArray(v)||p.length!==v.length)return false;
    for(let i=0;i<p.length;i++)if(!direct(p[i],v[i],[...path,i],cap))return false;
    return true;
  }
  switch(p){
    case "_":return true;
    case "int":return typeof v==="number";
    case "bool":return typeof v==="boolean";
    case "0":return v===0;
    case "false":return v===false;
    case "capture-int":case "capture-bool":
      if(typeof v!==(p==="capture-int"?"number":"boolean"))return false;
      cap.push([path,v]);return true;
    default:throw Error("atom");
  }
}
function plan(p,path=[],out=[]){
  if(Array.isArray(p)){
    out.push({path,arity:p.length});
    for(let i=0;i<p.length;i++)plan(p[i],[...path,i],out);
  }else out.push({path,atom:p});
  return out;
}
function execute(code,v,mut=""){
  const captures=[];
  for(const c of code){
    let x=v;
    for(const i of c.path){
      if(!Array.isArray(x)||i>=x.length)return null;
      x=x[i];
    }
    if("arity" in c){
      if(!Array.isArray(x)||(mut==="prefix"?x.length<c.arity:x.length!==c.arity))return null;
      continue;
    }
    const p=c.atom;
    if(p==="_")continue;
    if(p==="int"||p==="capture-int"){
      if(typeof x!=="number")return null;
    }else if(p==="bool"||p==="capture-bool"){
      if(typeof x!=="boolean")return null;
    }else if(p==="0"){
      if(mut==="coerce"?!(x===0||x===false):x!==0)return null;
    }else if(p==="false"){
      if(mut==="coerce"?!(x===0||x===false):x!==false)return null;
    }else throw Error("atom");
    if(p.startsWith("capture"))captures.push([c.path,x]);
  }
  return captures;
}
test('bounded nested shape projection preserves recursive exact arity and captures',()=>{
  let checks=0,matches=0,maxPlan=0;
  const mut={prefix:0,coerce:0};
  for(const p of patterns){
    const code=plan(p);
    maxPlan=Math.max(maxPlan,code.length);
    for(const v of subjects){
      const cap=[];
      const expect=direct(p,v,[],cap)?cap:null;
      const e=JSON.stringify(expect);
      if(e!==JSON.stringify(execute(code,v)))assert.deepEqual(execute(code,v),expect,JSON.stringify({p,v}));
      checks++;
      if(expect!==null)matches++;
      for(const m of Object.keys(mut))if(e!==JSON.stringify(execute(code,v,m)))mut[m]++;
    }
  }
  assert.equal(patterns.length,273);
  assert.equal(subjects.length,651);
  assert.equal(checks,177723);
  assert.equal(matches,4831);
  assert.deepEqual(mut,{prefix:13607,coerce:720});
  assert.equal(maxPlan,7);
  console.log('NESTED_TUPLE_SHAPE_REFINEMENT_HOST_ONLY '+JSON.stringify({checks,matches,mut,maxPlan}));
});
