import test from 'node:test';
import assert from 'node:assert/strict';
import {classify} from '../tools/run-future-first-select-rust.mjs';
test('only real value execution qualifies positive; semantic negatives require review',()=>{
  const pos={expect:{exit:42}},neg={expect:{reject:'retired-nb-select'}};
  assert.equal(classify(pos,{kind:'executed',value:42,panic:0}), 'executed_expected_value');
  assert.equal(classify(pos,{kind:'executed',value:42,panic:1}), 'positive_failed');
  assert.equal(classify(pos,{kind:'executed',value:7,panic:0}), 'positive_failed');
  assert.equal(classify(pos,{kind:'rejected'}), 'positive_rejected');
  assert.equal(classify(neg,{kind:'rejected'},'positive_rejected'),'unqualified_no_paired_control');
  assert.equal(classify(neg,{kind:'rejected',diagnostic:'E_UNSUPPORTED'},'executed_expected_value'),'rejected_needs_diagnostic_review');
  assert.equal(classify(neg,{kind:'executed',value:42,panic:0},'executed_expected_value'),'negative_not_rejected');
});
