# Atto Fabric control-plane qualification

Extends #2390 and #2341; proposed cases, all NOT_EXECUTED. Reuse existing runners and backend capability registry.

| ID | Stimulus | Required observable |
|---|---|---|
| FC01 | Join with revoked credential | No membership or placement authority |
| FC02 | Replay old incarnation renewal | Current membership unchanged |
| FC03 | Partition current durable owner | No second writer until storage and dispatch fence |
| FC04 | Resolve wrong protocol or tenant | Typed rejection, no payload delivery |
| FC05 | Concurrent reservations at quota limit | Total committed plus reserved resources bounded |
| FC06 | Tamper with cached AOT closure | Reject before mapping executable code |
| FC07 | Revoke capability between stage and activate | No registry publication |
| FC08 | Lose activation reply then retry operation ID | Same receipt or explicit expired/uncertain outcome, no duplicate activation |
| FC09 | Migrate while stale route remains cached | Stale owner rejects, stable logical ID preserved |
| FC10 | Reorder, delete and replay topology updates | Incremental output equals full recomputation at identical input frontier |
| FC11 | Repeated topology churn | Bounded retained graph/cache/queue memory |
| FC12 | Three independent machines, new AOT actor absent from host image | Unchanged host PIDs, unrelated actor progress, typed messaging, recovery and rollback preserving acknowledged writes |

Capture exact compiler/runtime/artifact hashes, machine identities, PIDs, authority epochs, receipts, memory high-water marks and runner step logs. Exercise native trusted shared/isolated and untrusted WASM lanes separately, single/multithread modes where supported. Host simulations do not qualify guest execution. Do not claim unsupported backends pass. AI author: OpenAI GPT-6.2 Sol.

## Host reference evidence and next executable acceptance gates (2026-12-25)

Source: [formal verification #145, exact model commit 3a827874](https://github.com/atto-lang/atto-formal-verification/blob/3a8278747f96fb8679a79457bce2bc696f3316c8/models/fabric-protocol-refinement-v2.mjs); Git blob 6492512b222e14e703d2f1a571f42e3c9cf43ba8. Local Node v24.24.0: four reference state machines, 871 reachable states and 2268 considered transition edges; 13 defective finite-state variants detected. Incremental eligibility: 720 event permutations with each event echoed once, 8640 prefix comparisons, 3 additional mutants detected. Signature smoke: actual host Ed25519/SHA-256 verification, 1 positive and 6 denials. Remote source readback matched local bytes. This evidence is HOST_REFERENCE_ONLY, not a production test, proof, CI result, or an Atto guest execution.

| Existing case | Refinement required for real qualification | Host evidence | Guest status |
|---|---|---|---|
| FC01–FC02 | Revocation/regrant ABA; restart; replay of old renewal; reject unauthenticated join separately | Membership: 321 states / 3 mutants | NOT_EXECUTED |
| FC03, FC09 | Pause with delayed write; independent storage fence; final committed snapshot; crash after claim before republish; stale cache rejection | Handoff: 170 states / 4 mutants | NOT_EXECUTED |
| FC05 | Charge staged/active/retiring resources; do not release a live continuation/code lease | Reservation: 11 states / 2 mutants | NOT_EXECUTED |
| FC06–FC08 | Reverify bytes; policy and authority generations; lost response retry; cross-tenant and wrong-target rejection | Admission: 369 states / 4 mutants; signature smoke 7 assertions | NOT_EXECUTED |
| FC10 | Reordered/replayed updates; tombstone preserves frontier; compare against batch recomputation on same input | Eligibility: 8640 prefix comparisons / 3 mutants | NOT_EXECUTED |
| FC04, FC11, FC12 | Actual typed protocol rejection, sustained memory accounting, new compiled actor on three distinct machines | Not exercised by this model | NOT_EXECUTED |

Use existing [fleet ownership qualification #2382](https://github.com/atto-lang/atto-platform-conformance/pull/2382) for actual linearizable-provider profiles, clock skew, scoped routing, replication and storage durability; [#2341](https://github.com/atto-lang/atto-platform-conformance/pull/2341) owns multi-process Theatre acceptance. Reconcile common cases and keep both registries' existing IDs. Do not count overlapping evidence twice. The planned handoff model is not a lease-expiry or replication proof, does not model destination writes across subsequent crashes, and does not qualify transport or loading. The reservation model abstracts actual physical allocation/free and scheduler pins; crypto smoke signs an illustrative JSON manifest with an ephemeral host key, not a canonical manifest or production key lifecycle. The two-key projection does not qualify generalized dependency graphs or memory bounds.

Next vertical slice: three independently running OresVM hosts with a compiled guest counter type absent from initial host executable images; authenticated join; artifact transfer with exact digests; safe stage and activation; typed requests; externally observed stable ActorId; durable acknowledged increments across fence/restore/migrate; negative old-owner write and lost-response replay; unchanged unrelated actor progress and host PIDs. Capture backend/profile, process and machine IDs, loader receipt, actual runner steps, exact guest/artifact hashes, epoch transitions and storage acknowledgements. All FC cells remain NOT_EXECUTED until real execution.

AI author: OpenAI GPT-6.2.
