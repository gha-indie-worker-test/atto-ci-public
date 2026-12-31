// Fixed host-producer corpus only; not a general JSON admission boundary.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkVC } from './cbc-affine-vc-v1.mjs';

const path = process.argv[2];
if (!path || process.argv.length !== 3) throw Error('usage: node formal/cbc-affine-withdraw-producer-v1.mjs <trusted-local-output.jsonl>');
const data = readFileSync(path,'utf8');
assert.ok(data.length < 32768 && data.endsWith('\n'));
const rows = data.slice(0,-1).split('\n').map(line=>JSON.parse(line));
assert.equal(rows.length,12);
let index=0, proven=0, disproved=0;
for(const bound of ['9223372036854775807','0','7']) {
  for(const relation of [false,true]) for(const upper of [false,true]) {
    const expected = {version:1,theory:'affine-int-ge0',id:'CBC.withdraw.'+(upper?'upper':'lower'),variables:['b','a'],
      assumptions:[['0','1','0'],['0','0','1'],[bound,'-1','0'],[bound,'0','-1']],goal:upper?[bound,'-1','1']:['0','1','-1']};
    if(relation) expected.assumptions.push(['0','1','-1']);
    const row = rows[index++];
    assert.deepEqual(Object.keys(row).sort(),['evidence','vc']);
    assert.deepEqual(row.vc,expected); // compare against independently reconstructed fixture obligations
    const result = checkVC(expected,row.evidence);
    if(!upper && !relation && bound!=='0') {
      assert.equal(result.status,'DISPROVED');
      assert.deepEqual(result.point,['0','1']);
      disproved++;
    } else {
      assert.equal(result.status,'PROVEN');
      proven++;
    }
  }
}
assert.deepEqual([proven,disproved],[10,2]);
console.log(JSON.stringify({scope:'HOST_PRODUCER_FIXTURE_ONLY',proven,disproved}));
