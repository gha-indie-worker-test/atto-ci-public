// HOST ONLY: bounded refinement of suffix feasibility and reconstruction.
import assert from 'node:assert/strict';
import test from 'node:test';
const atoms=['...','_','0','1','capture'];
function* words(alphabet,max,p=[]){
  yield p;
  if(p.length<max)for(const x of alphabet)yield* words(alphabet,max,[...p,x]);
}
function brute(p,v,i=0,j=0,rests=[],captures=[]){
  if(i===p.length)return j===v.length?{rests,captures}:null;
  const x=p[i];
  if(x==='...'){
    for(let k=j;k<=v.length;k++){
      const w=brute(p,v,i+1,k,[...rests,k-j],captures);
      if(w)return w;
    }
    return null;
  }
  if(j===v.length||(['0','1'].includes(x)&&Number(x)!==v[j]))return null;
  return brute(p,v,i+1,j+1,rests,x==='capture'?[...captures,j]:captures);
}
function dp(p,v,mut=''){
  const m=p.length,n=v.length;
  const d=Array.from({length:m+1},()=>Array(n+1).fill(false));
  d[m][n]=true;
  for(let i=m-1;i>=0;i--)for(let j=n;j>=0;j--)
    d[i][j]=p[i]==='...'
      ?d[i+1][j]||(j<n&&d[i][j+1])
      :j<n&&(p[i]==='_'||p[i]==='capture'||Number(p[i])===v[j])&&d[i+1][j+1];
  if(!d[0][0])return null;
  let cursor=0;
  const rests=[],captures=[];
  for(let i=0;i<m;i++){
    if(p[i]==='...'){
      const old=cursor;
      let found=false;
      for(let j=mut==='backward'?0:cursor;j<=n;j++){
        if(d[i+1][j]&&(!found||mut==='last')){
          cursor=j;found=true;
        }
      }
      assert.ok(found,'feasible state must have a reconstruction');
      rests.push(cursor-old);
    }else{
      if(p[i]==='capture')captures.push(cursor);
      cursor++;
    }
  }
  assert.equal(cursor,n,'anchored match consumes the subject');
  return {rests,captures};
}
test('bounded suffix recurrence refines independent ordered recursion',()=>{
  const ps=[...words(atoms,5)].filter(p=>!p.some((x,i)=>x==='...'&&p[i+1]==='...'));
  const vs=[...words([0,1,2],5)];
  let cases=0,matches=0,interiorMatches=0;
  const mutations={last:0,backward:0};
  for(const p of ps)for(const v of vs){
    const a=brute(p,v),b=dp(p,v);
    const expected=JSON.stringify(a);
    if(JSON.stringify(b)!==expected)assert.deepEqual(b,a,JSON.stringify({p,v}));
    cases++;
    if(a){
      matches++;
      if(p.some((x,i)=>x==='...'&&i>0&&i<p.length-1))interiorMatches++;
      for(const mut of Object.keys(mutations)){
        try{if(JSON.stringify(dp(p,v,mut))!==expected)mutations[mut]++;}
        catch{mutations[mut]++;}
      }
    }
  }
  assert.equal(ps.length,3410);
  assert.equal(vs.length,364);
  assert.equal(cases,1241240);
  assert.equal(matches,226601);
  assert.equal(interiorMatches,119616);
  assert.deepEqual(mutations,{last:43802,backward:24494});
  console.log('LIST_INTERIOR_REFINEMENT_HOST_ONLY '+JSON.stringify({cases,matches,interiorMatches,mutations}));
});
