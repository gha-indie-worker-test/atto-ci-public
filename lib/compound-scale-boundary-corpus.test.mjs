import test from 'node:test';
import assert from 'node:assert/strict';
import {compoundScaleBoundaryCases as rows} from './compound-scale-boundary-corpus.mjs';
test('48 unique signed-scale source cases cover every proof factor',()=>{
  assert.equal(rows.length,48);
  assert.equal(new Set(rows.map(r=>r.source)).size,48);
  assert.equal(new Set(rows.map(r=>r.text)).size,48);
  const max=9223372036854775807n;
  const groups=new Map();
  for(const r of rows){
    const m=/^generated-scale-(\d+)-(.+)\.atto$/.exec(r.source);
    assert.ok(m);
    const factor=BigInt(m[1]);
    const g=groups.get(factor)||new Map();g.set(m[2],r);groups.set(factor,g);
    assert.ok(r.text.includes('define unit ScaledSpeed: Velocity = Speed * '+factor+';'));
  }
  assert.deepEqual([...groups.keys()],[2n,3n,5n,7n,8n,10n,1000n,1000000n]);
  for(const [f,g] of groups){
    assert.equal(g.size,6);
    const upper=BigInt(g.get('exact-down').expected.decimal);
    const scaled=BigInt(g.get('upper').expected.decimal);
    assert.equal(scaled,upper*f);
    assert.ok(scaled<=max && scaled+f>max);
    assert.equal(g.get('upper-plus-one').expected.category,'E_UNIT_RANGE');
    assert.equal(g.get('inexact-down').expected.category,'E_UNIT_INEXACT');
    assert.equal((scaled-1n)%f,f-1n);
    assert.equal(g.get('negative-truncate').expected.decimal,'-1');
    assert.equal(g.get('positive-truncate').expected.decimal,'1');
    assert.equal((-f-1n)/f,-1n);
    assert.equal((f+1n)/f,1n);
  }
});
