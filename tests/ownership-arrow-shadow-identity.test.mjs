// Finite reference model of injective resolved binding identities, not compiler evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
test('scalar transfer compares binding identities rather than spellings',()=>{
 const names=['a','b','c'],slots=[...names,'$let_shadow_1','$let_shadow_2','$let_shadow_3'];
 let environments=0,pairs=0,oldFalseAccept=0,shadowCases=0,renameChecks=0;
 for(const a of slots)for(const b of slots)for(const c of slots){
  const env={a,b,c};
  if(new Set(Object.values(env)).size!==3)continue;
  if(names.some(n=>names.includes(env[n])&&env[n]!==n))continue;
  environments++;
  for(const dst of names)for(const src of names){
   const expected=src===dst,actual=env[src]===env[dst],old=env[src]===dst;
   assert.equal(actual,expected);
   pairs++;
   if(expected&&env[dst]!==dst)shadowCases++;
   if(expected&&!old)oldFalseAccept++;
   assert.equal(actual,'fresh:'+env[src]==='fresh:'+env[dst]);
   renameChecks++;
  }
 }
 assert.deepEqual({environments,pairs,oldFalseAccept,shadowCases,renameChecks},
   {environments:34,pairs:306,oldFalseAccept:63,shadowCases:63,renameChecks:306});
});
