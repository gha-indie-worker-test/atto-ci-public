// HOST ONLY: finite typed fixed-width repetition and capture refinement.
import assert from 'node:assert/strict';
import test from 'node:test';
const alphabet=[0,1,false,true];
const atoms=['_','int','bool','0','1','false','true','capture-int','capture-bool'];
const parts=atoms.map(a=>({a,n:1,repeat:false})).concat(
  atoms.filter(a=>!a.startsWith('capture')).flatMap(a=>[0,1,2,3].map(n=>({a,n,repeat:true}))));
function* words(a,max,p=[]){
  yield p;
  if(p.length<max)for(const x of a)yield* words(a,max,[...p,x]);
}
function testAtom(a,x,loose=false){
  switch(a){
    case '_':return true;
    case 'int':case 'capture-int':return typeof x==='number';
    case 'bool':case 'capture-bool':return typeof x==='boolean';
    default:{const y=JSON.parse(a);return loose?Number(x)===Number(y):x===y;}
  }
}
function recursive(p,v,i=0,j=0,c=[]){
  if(i===p.length)return j===v.length?c:null;
  const {a,n}=p[i];
  if(j+n>v.length)return null;
  for(let k=0;k<n;k++)if(!testAtom(a,v[j+k]))return null;
  return recursive(p,v,i+1,j+n,a.startsWith('capture')?[...c,[j,v[j]]]:c);
}
function expanded(p,v,mode=''){
  const q=p.flatMap(({a,n})=>Array(n).fill(a));
  if(mode==='prefix'?q.length>v.length:q.length!==v.length)return null;
  const c=[];
  for(let j=0;j<q.length;j++){
    if(!testAtom(q[j],v[j],mode==='coerce'))return null;
    if(q[j].startsWith('capture'))c.push([j,v[j]]);
  }
  return c;
}
test('typed fixed-width expansion refines ordered segments, exact arity and captures',()=>{
  const patterns=[...words(parts,2)],subjects=[...words(alphabet,4)];
  let cases=0,matched=0;
  const mutants={prefix:0,coerce:0};
  for(const p of patterns)for(const v of subjects){
    const a=JSON.stringify(recursive(p,v));
    const b=JSON.stringify(expanded(p,v));
    if(a!==b)assert.deepEqual(JSON.parse(b),JSON.parse(a),JSON.stringify({p,v}));
    cases++;
    if(a!=='null')matched++;
    for(const k of Object.keys(mutants))if(a!==JSON.stringify(expanded(p,v,k)))mutants[k]++;
  }
  assert.equal(patterns.length,1407);
  assert.equal(subjects.length,341);
  assert.equal(cases,479787);
  assert.equal(matched,9997);
  assert.deepEqual(mutants,{prefix:90052,coerce:6720});
  console.log('TYPED_TUPLE_REPEAT_REFINEMENT_HOST_ONLY '+JSON.stringify({cases,matched,mutants}));
});
