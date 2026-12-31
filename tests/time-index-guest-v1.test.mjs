import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../contracts/time-index-guest-v1/'+p,import.meta.url));
const raw=read('kernels.atto'), suffix=read('main-suffix.atto').toString(), v=JSON.parse(read('vectors.json'));
const MAX=(1n<<63n)-1n;
function oracle(op,a){let [x,y,z,w]=a;switch(op){case"extent":return x>=0n&&y>0n&&z>=0n&&(z===0n||x+(z-1n)*y<=MAX);case"window":return x>=0n&&x<y&&x<=z&&z<y;case"overlap":return x<y&&z<w&&(x>z?x:z)<(y<w?y:w);case"ring":return x>0n&&y>=0n&&y<x&&z>=0n&&z<x?(y+z)%x:null;case"midpoint":return x>=0n&&y>x?(x+y)/2n:null;case"nearest":return x<=y&&y<=z?(y-x<=z-y?x:z):null}}
const names={"extent":"regular_extent_valid","window":"window_contains","overlap":"time_intervals_overlap","ring":"ring_index","midpoint":"time_index_midpoint","nearest":"time_nearest_tick"};
test('pinned source bytes and independent exact integer vectors; no guest claim',()=>{
  assert.equal(v.scope,'TARGET_ONLY');
  assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),v.kernelBlob);
  assert.equal(v.kernelBlob,'7bacc0c0bfa3667dde8c073067cd9400cbb340c8');
  assert.equal(v.expectedResult,42);assert.equal(v.cases.length,32);
  for(const [i,c] of v.cases.entries()){
    assert.equal(c.id,i+1);assert.ok(c.args.every(x=>/^-?(0|[1-9][0-9]*)$/.test(x)));
    const expected=oracle(c.op,c.args.map(BigInt));
    assert.equal(typeof expected==='bigint'?String(expected):expected,c.expected);
    const call=names[c.op]+'('+c.args.join(', ')+')';
    const condition=typeof c.expected==='boolean'?'('+call+' eq '+c.expected+')':c.expected===null?'time_expect_none('+call+')':'time_expect_some('+call+', '+c.expected+')';
    assert.ok(suffix.includes('  if '+condition+' eq false then return '+c.id+'; fi\n'));
  }
  assert.equal((suffix.match(/then return [0-9]+; fi/g)||[]).length,32);
  assert.match(suffix,/return 42;\n}\n$/);
});
