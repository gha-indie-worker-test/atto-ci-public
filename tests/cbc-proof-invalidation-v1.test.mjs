import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidatedProofs } from '../formal/cbc-proof-invalidation-v1.mjs';
const h='a'.repeat(64), changed='b'.repeat(64), names=['A','B','C','D'];
test('all 4096 directed graphs and 16 change sets: independent reachability oracle',()=>{
  const edges=[];for(let i=0;i<4;i++)for(let j=0;j<4;j++)if(i!==j)edges.push([i,j]);
  let cases=0;
  for(let mask=0;mask<4096;mask++) {
    const reach=Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>i===j));
    const deps=names.map(()=>[]);
    edges.forEach(([i,j],k)=>{if(mask&(1<<k)){reach[i][j]=true;deps[i].push(names[j]);}});
    for(let k=0;k<4;k++)for(let i=0;i<4;i++)for(let j=0;j<4;j++)reach[i][j] ||= reach[i][k]&&reach[k][j];
    const before=names.map((n,i)=>[n,h,deps[i]]);
    for(let m=0;m<16;m++) {
      const after=names.map((n,i)=>[n,m&(1<<i)?changed:h,deps[i]]);
      const expected=names.filter((_,i)=>reach[i].some((r,j)=>r&&Boolean(m&(1<<j))));
      assert.deepEqual(invalidatedProofs(before,after),expected);cases++;
    }
  }
  assert.equal(cases,65536);
});
test('edge edits, addition, deletion and cycles use union of old and new dependencies',()=>{
  const a=[['A',h,['B']],['B',h,['C']],['C',h,[]],['D',h,[]]];
  assert.deepEqual(invalidatedProofs(a,[['A',h,['B']],['B',h,[]],['C',h,[]],['D',h,[]]]),['A','B']);
  assert.deepEqual(invalidatedProofs(a,[['A',h,['B']],['B',h,[]],['D',h,[]]]),['A','B','C']);
  assert.deepEqual(invalidatedProofs(a,[...a,['E',h,['A']]]),['E']);
  assert.deepEqual(invalidatedProofs(a,[['A',h,['B']],['B',h,['C']],['C',h,['A']],['D',h,[]]]),['A','B','C']);
  assert.deepEqual(invalidatedProofs(a,[...a].reverse()),[]);
});
test('malformed or incomplete graph never reports an empty safe set',()=>{
  for(const bad of [[['A',h,['missing']]],[['A',h,[]],['A',h,[]]],[['A',h,['A','A']]],[['A','bad',[]]],Array(257).fill(['A',h,[]]),[['A',h,['A','B']],['B',h,['B','A']]]]) assert.throws(()=>invalidatedProofs([],bad));
});
