// Independent model of the bounded adjacent compare-exchange schedule.
import assert from 'node:assert/strict';
let cases=0, comparisons=0, stability=0, mutation=0;
for(let n=1;n<=16;n++){
  for(let mask=0;mask<(1<<n);mask++){
    for(const desc of [false,true]){
      const a=Array.from({length:n},(_,i)=>({key:(mask>>i)&1,id:i}));
      const original=a.slice();
      for(let pass=1;pass<n;pass++)
        for(let j=0;j<n-pass;j++){
          comparisons++;
          if(desc?a[j].key<a[j+1].key:a[j].key>a[j+1].key)
            [a[j],a[j+1]]=[a[j+1],a[j]];
        }
      const expected=original.slice().sort((x,y)=>(desc?y.key-x.key:x.key-y.key)||x.id-y.id);
      assert.deepEqual(a,expected);
      cases++;stability++;
      // Mutation: skipping the final adjacent comparison can leave inversions.
      if(n>1){
        const bad=original.slice();
        for(let pass=1;pass<n;pass++)
          for(let j=0;j<n-pass;j++){
            if(pass===n-1&&j===0)continue;
            if(desc?bad[j].key<bad[j+1].key:bad[j].key>bad[j+1].key)
              [bad[j],bad[j+1]]=[bad[j+1],bad[j]];
          }
        if(bad.some((x,i)=>i>0&&(desc?bad[i-1].key<x.key:bad[i-1].key>x.key)))mutation++;
      }
    }
  }
}
assert.equal(cases,262140);assert.equal(stability,cases);assert.ok(mutation>0);
console.log(`NET_SORT_ZERO_ONE_PASS cases=${cases} comparisons=${comparisons} stable_cases=${stability} mutation_witnesses=${mutation} implementation_proof=0`);
