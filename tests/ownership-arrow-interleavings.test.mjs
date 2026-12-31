import test from 'node:test';
import assert from 'node:assert/strict';
import {checkInterleavings} from '../proofs/ownership-arrow-interleavings.mjs';
const result=checkInterleavings();
const expected={
  "baseline": {
    "states": 8105,
    "edges": 41168,
    "rejected": 129037,
    "coverage": [
      "callback-after-close",
      "cancel-wins",
      "close-with-inflight-cleanup",
      "commit-wins",
      "duplicate-finish",
      "parallel-cleanup",
      "quiescent-close-receipt",
      "reuse-with-deferred-retirement",
      "stale-snapshot-after-reuse"
    ]
  },
  "mutants": {
    "stale_snapshot": {
      "error": "stale callback changes ownership",
      "trace": [
        {
          "op": "begin"
        },
        {
          "op": "read",
          "w": 0,
          "t": 1,
          "kind": "commit"
        },
        {
          "op": "read",
          "w": 1,
          "t": 1,
          "kind": "commit"
        },
        {
          "op": "finish",
          "w": 0
        },
        {
          "op": "finish",
          "w": 1
        }
      ]
    },
    "double_claim": {
      "error": "ownership conservation/exclusive retirement",
      "trace": [
        {
          "op": "close"
        },
        {
          "op": "claim",
          "w": 0,
          "id": 0
        }
      ]
    },
    "lost_cleanup": {
      "error": "ownership conservation/exclusive retirement",
      "trace": [
        {
          "op": "close"
        },
        {
          "op": "claim",
          "w": 0,
          "id": 0
        },
        {
          "op": "clean",
          "w": 0
        }
      ]
    },
    "early_receipt": {
      "error": "closure receipt before quiescence",
      "trace": [
        {
          "op": "close"
        },
        {
          "op": "receipt"
        }
      ]
    }
  },
  "scope": "two generations, two callback workers, two cleanup workers, atomic abstract microsteps; not a weak-memory, liveness or compiler proof"
};
test('exhaustive bounded interleavings preserve abstract ownership',()=>{
  assert.deepEqual(result.baseline,expected.baseline);
  assert.equal(result.scope,expected.scope);
});
for(const name of Object.keys(expected.mutants)){
  test('finds counterexample: '+name,()=>assert.deepEqual(result.mutants[name],expected.mutants[name]));
}
test('no unaccounted mutation outcomes',()=>assert.deepEqual(Object.keys(result.mutants),Object.keys(expected.mutants)));
