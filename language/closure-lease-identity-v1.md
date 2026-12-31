# Closure lease identity reference

Complement to closure retirement and generation exhaustion. Each abstract lease binds actor identity, actor incarnation, allocation generation and unique per-allocation lease identifier plus authenticated admission. A released identifier is not reissued within its allocation; a draining allocation denies new leases but allows valid existing leases to finish. Reclamation follows the last release. Incarnation and generation changes require a vacant slot. Invalid/foreign/stale/duplicate releases leave state unchanged; actual synchronization and authentication remain runtime obligations.

The bounded model enumerates a single slot, two incarnations, two allocation generations per incarnation, and two lease identities per allocation; a second actor identity is a negative access control, not a concurrent allocator. It compares release decisions to a separately enumerated live-token set and checks exact drop accounting. It does not model actual memory accesses, arbitrary generation width, cross-actor transfer, thread interleavings inside operations or compiler refinement.

Execute `node formal/check-closure-lease-identity-v1.mjs`. Initial V8 run: `{"states":116,"transitions":183,"releaseChecks":5568,"validReleases":80,"dropTransitions":48,"rejections":{"foreign":80,"oldEpoch":80,"oldGen":160,"duplicate":80,"unauthorized":80,"retiredAcquire":8}}`.
