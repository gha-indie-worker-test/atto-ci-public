import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyPhysicalPins} from '../proofs/ownership-physical-pins.mjs';
const result=verifyPhysicalPins();
const expected={
  "baseline": {
    "states": 1710,
    "edges": 6861,
    "rejected": 32469,
    "coverage": [
      "admitted-work-starts-after-retire",
      "duplicate-release",
      "first-of-two-releases",
      "incarnation-reuse",
      "observer-cancel-during-physical-work",
      "physical-reclaim",
      "retire-during-physical-work",
      "stale-release-with-new-pin"
    ]
  },
  "mutants": {
    "cancel_unpins": {
      "error": "physical work lacks lifetime pin",
      "trace": [
        {
          "op": "register",
          "i": 0
        },
        {
          "op": "cancel",
          "i": 0
        }
      ]
    },
    "early_reclaim": {
      "error": "physical work survives reclaimed incarnation",
      "trace": [
        {
          "op": "register",
          "i": 0
        },
        {
          "op": "retire"
        },
        {
          "op": "reclaim"
        }
      ]
    },
    "stale_release": {
      "error": "physical work lacks lifetime pin",
      "trace": [
        {
          "op": "register",
          "i": 0
        },
        {
          "op": "retire"
        },
        {
          "op": "start",
          "i": 0
        },
        {
          "op": "finish",
          "i": 0
        },
        {
          "op": "release",
          "i": 0
        },
        {
          "op": "reclaim"
        },
        {
          "op": "reuse"
        },
        {
          "op": "register",
          "i": 2
        },
        {
          "op": "release",
          "i": 0
        }
      ]
    }
  },
  "scope": "two incarnations and two external operations each; atomic abstract transitions, trusted physical completion, no weak-memory or liveness proof"
};
test('bounded physical lifetime graph',()=>assert.deepEqual(result.baseline,expected.baseline));
for(const name of Object.keys(expected.mutants)){
 test('detects '+name,()=>assert.deepEqual(result.mutants[name],expected.mutants[name]));
}
test('limits and mutation inventory',()=>{
 assert.equal(result.scope,expected.scope);
 assert.deepEqual(Object.keys(result.mutants),Object.keys(expected.mutants));
});
