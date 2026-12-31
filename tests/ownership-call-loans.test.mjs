import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyCallLoans} from '../proofs/ownership-call-loans.mjs';
const result=verifyCallLoans();
const expected={
  "baseline": {
    "states": 392,
    "edges": 1716,
    "rejected": 3772,
    "coverage": [
      "argument-failure-unwind",
      "body-failure-unwind",
      "exclusive-call-loan",
      "move-after-no-live-loan",
      "nested-argument-loan",
      "nested-return-preserves-parent",
      "overlapping-readers"
    ]
  },
  "mutants": {
    "overlap": {
      "error": "exclusive loan overlaps another loan",
      "trace": [
        {
          "op": "push"
        },
        {
          "op": "read",
          "owner": 0
        },
        {
          "op": "write",
          "owner": 0
        }
      ]
    },
    "immutable_write": {
      "error": "immutable root grants exclusive authority",
      "trace": [
        {
          "op": "push"
        },
        {
          "op": "write",
          "owner": 1
        }
      ]
    },
    "release_outer": {
      "error": "nested frame retires parent loans",
      "trace": [
        {
          "op": "push"
        },
        {
          "op": "read",
          "owner": 0
        },
        {
          "op": "push"
        },
        {
          "op": "throw"
        }
      ]
    },
    "move_live_loan": {
      "error": "moved root retains a loan",
      "trace": [
        {
          "op": "push"
        },
        {
          "op": "read",
          "owner": 0
        },
        {
          "op": "move",
          "owner": 0
        }
      ]
    }
  },
  "scope": "two distinct named roots, one immutable, two nested synchronous frames and two loan arguments per frame; no reborrows, suspension, alias projections, compiler refinement or liveness proof"
};
test('bounded synchronous frame and loan graph',()=>assert.deepEqual(result.baseline,expected.baseline));
for(const name of Object.keys(expected.mutants))test('detects '+name,()=>assert.deepEqual(result.mutants[name],expected.mutants[name]));
test('scope and mutation inventory',()=>{
 assert.equal(result.scope,expected.scope);
 assert.deepEqual(Object.keys(result.mutants),Object.keys(expected.mutants));
});
