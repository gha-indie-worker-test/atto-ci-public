// Bounded reference model: assumes exact predecessor initialization masks.
// This is not proof of parser, checker, lowering, native ABI or runtime refinement.
import test from 'node:test';
import assert from 'node:assert/strict';
function analyzeInit() {
 const fields=[0,1,2,3], max=16;
 const has=(mask,bit)=>Boolean(mask&(1<<bit));
 const counts={states:0,queries:0,sequenceChecks:0,equalJoins:0,unionReadFalseGrants:0,intersectionWriteFalseGrants:0,dropSecondWriteFalseGrants:0};
 for(let entry=0;entry<max;entry++)for(let a=0;a<max;a++)for(let b=0;b<max;b++)for(let c=0;c<max;c++){
  const paths=[a,b,c];if(!paths.every(p=>(p&entry)===entry))continue;
  counts.states++;
  const must=a&b&c,may=a|b|c;
  const eq=a===b&&b===c;if(eq){counts.equalJoins++;if(must!==a||may!==a)throw Error("equal join mismatch")}
  if((must&entry)!==entry)throw Error("entry lost");
  for(let q=0;q<max;q++){
   counts.queries++;
   const readOracle=paths.every(p=>fields.every(f=>!has(q,f)||has(p,f)));
   const freshOracle=paths.every(p=>fields.every(f=>!has(q,f)||!has(p,f)));
   if(((must&q)===q)!==readOracle||((may&q)===0)!==freshOracle)throw Error("join mismatch");
   if((may&q)===q&&!readOracle)counts.unionReadFalseGrants++;
   if((must&q)===0&&!freshOracle)counts.intersectionWriteFalseGrants++;
   if(!freshOracle)continue;
   const updated=paths.map(p=>p|q),nextMay=may|q,nextMust=must|q;
   for(let second=0;second<max;second++){
    counts.sequenceChecks++;
    const fresh2=updated.every(p=>fields.every(f=>!has(second,f)||!has(p,f)));
    const read2=updated.every(p=>fields.every(f=>!has(second,f)||has(p,f)));
    if(((nextMay&second)===0)!==fresh2||((nextMust&second)===second)!==read2)throw Error("transfer mismatch");
    if((may&second)===0&&!fresh2)counts.dropSecondWriteFalseGrants++;
   }
  }
 }
 return counts;
}
test('three-predecessor initialization and sequential transfer agree with fieldwise oracle', () => {
  assert.deepEqual(analyzeInit(), {"states":6561,"queries":104976,"sequenceChecks":160000,"equalJoins":81,"unionReadFalseGrants":68880,"intersectionWriteFalseGrants":55536,"dropSecondWriteFalseGrants":6095});
});
