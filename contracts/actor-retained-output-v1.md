# Retained actor output accounting v1

Refines the earlier retirement reference's blanket zeroing: normal successful physical retirement reclaims actor-local heap charges and seals new output admission, but unread stream items retain their original owner's accounting until consumed or otherwise physically discarded. The global budget includes those retained charges even when the actor has retired. Draining one stream cannot refund another stream, and repeated empty drains cannot change the ledger. Logical stop request and physical retirement are distinct; output during authorized final cleanup before finalization is outside this model. Runtime shutdown, cancellation, failure and explicit discard need separate refinement; do not infer their semantics from this normal-retirement model.

Two actor slots, two ordered output items per actor, weights 1/2, heap unit allocation/refund, actor caps 2/3 and global caps 1–4. Candidate ledger updates are compared with an independent oracle deriving charges from heap plus buffered item identities. Actual V8 reference execution:

```json
{"scenarios":16,"states":3496,"edges":34960,"retiredWithOutput":1144,"postRetireDrain":736,"quotaDenied":160,"mutants":{"earlyRefund":1144,"leakDrain":1880,"peerRetire":2720,"ignoreRetained":260,"emitAfterRetire":736}}
```

Java source correspondence: atto-source.java main e8c6f3c0479b18e03247c382347481fe8410caa8, ActorRuntime.java blob c184d472a116d5b70a5c98114797111e5b918077. Finalization closes output stream (11753); reserveOutput and releaseOutput (11962–12022) use OUTPUT ledger and shared runtime quota; global budget includes private and shared counters (7998–8036). Existing ActorUpgradeBudgetCorrespondenceTest verifies one buffered item survives retirement; source inspection is not execution. This abstract atomic reference does not prove production runtime concurrency, stream cancellation, physical memory, or backend parity. Require real guest/runtime tests per backend before implementation certification.
