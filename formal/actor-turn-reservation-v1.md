# Actor turn reservation v1

Extends actor-lifetime-composition-v1 with **split acquisition**, in-flight admission debt, two independently recycled actor domains and two repeated slot issuances per incarnation. The previous model admitted and completed loans atomically. This is a separate bounded sequentially consistent transition model, not a C++ memory-model proof, scheduler refinement or language rule. One slot and one in-flight acquire per actor; publication linearizes before sealing, return may occur later; external caller lifetime remains separately required. Retirement requires sealed admission, no in-flight acquisition, no published credit. A foreign actor, stale epoch or stale serial cannot settle a live credit.

Run `node formal/actor-turn-reservation-v1.mjs`. Authoring replay: 4900 states, 156800 attempted transitions, 11 mutation counterexamples, 7 non-vacuity classes. No compiler or guest evidence. Full multiple-acquirer/slot, weak memory, fairness and physical scheduler proof pending.

## Executed evidence

Exact public model and workflow blobs `c1c6b840e97ef71a5c0a28998cb27f0d6be59da4` and `1e5944b2cbe714d789a69ade4e71861bb9760f84` executed successfully on [carrier run 49215422963](https://github.com/zed-pkg/atto-ci/actions/runs/49215422963). All seven non-vacuity classes and eleven mutation witnesses reproduced; 4,900 reachable states and 156,800 attempts. Host model only. No backend runtime, source lowering, weak-memory or liveness claim.
