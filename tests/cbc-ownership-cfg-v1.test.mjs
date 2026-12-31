import test from 'node:test';
import assert from 'node:assert/strict';
import {verify} from './cbc-ownership-cfg-v1.mjs';

test('loop reacquires authority, cancellation and error settle, transfer failure retains', () => {
  const cfg = [
    ['authorize',1,6], ['send',2,6], ['await',3,6,6], ['branch',0,4],
    ['authorize',5,6], ['transfer',7,6], ['settle',7], ['exit']
  ];
  assert.equal(verify(cfg),8);
  for (const edge of [2,3]) {
    const broken = structuredClone(cfg);
    broken[2][edge] = 7;
    assert.throws(() => verify(broken),/live obligation|ownership join/);
  }
  assert.equal(verify([['borrow',1],['release',2],['settle',3],['exit']]),4);
});
test('late incoming paths invalidate already visited grants', () => {
  assert.throws(() => verify([
    ['authorize',1,3],['send',2,3],['branch',1,3],['settle',4],['exit']
  ]), /missing authority at 1/);
  for (const fork of [[1,2],[2,1]]) assert.throws(() => verify([
    ['branch',...fork],['authorize',3,4],['revoke',3],['send',4,4],['settle',5],['exit']
  ]), /missing authority/);
});
test('reject stale authority, moved tokens, suspension under loan and forged control flow', () => {
  for (const kill of [['await',2,3,3],['revoke',2]]) assert.throws(() => verify([
    ['authorize',1,3],kill,['transfer',4,3],['settle',4],['exit']
  ]), /missing authority/);
  assert.throws(() => verify([['borrow',1],['await',2,2,2],['exit']]),/exclusive/);
  assert.throws(() => verify([['settle',1],['settle',2],['exit']]),/exclusive/);
  assert.throws(() => verify([['branch',1,2],['settle',2],['branch',2,2]]),/ownership join/);
  assert.throws(() => verify([['await',1,1],['exit']]),/bad instruction/);
  assert.throws(() => verify([['settle',1],['exit'],['forge']]),/bad instruction/);
  assert.throws(() => verify([['branch',0,2]]),/bad edge/);
});
test('all short straight-line traces agree with independent token accounting', () => {
  const ops = ['borrow','release','settle','revoke'];
  let checked = 0;
  function visit(trace, live, loans, legal) {
    const cfg = trace.map((op,i) => [op,i+1]);
    cfg.push(['exit']);
    if (legal && live === 0 && loans === 0) assert.equal(verify(cfg),cfg.length);
    else assert.throws(() => verify(cfg));
    checked++;
    if (trace.length === 6) return;
    for (const op of ops) visit([...trace,op], live-Number(op==='settle'),
      loans+Number(op==='borrow')-Number(op==='release'),
      legal && live===1 && loans===Number(op==='release'));
  }
  visit([],1,0,true);
  assert.equal(checked,5461);
});
