# Cleanup borrow retention v1

Companion to stack-local-cleanup-retirement-v1 and atto-spec #512. This finite interleaving model has two independent logical receive contexts, one recovery registration per context, up to two initialized capture fields, an owner resource, a borrow, one external acknowledgement pin, and two generations. The owner cannot drop while borrowed. Cancel may leave an external acknowledgement pending after the carrier relinquishes the execution context; retirement must wait. Cross-context operations and stale acknowledgements are prohibited. Partial capture rollback accounts for initialized fields, including the borrowed resource reference.

Run: `node bin/cleanup-borrow-retention-v1.mjs`.

Local model result: 58,564 states, 149,556 transitions; 1,024 states with both borrows live, 3,808 states with at least one retained pinned context; 10,164 reuse, 2,904 rollback and 968 invocation edges. Five injected negative controls detected. These are abstract edge/state counts, not counts of actual guest invocations.

Limitations: interleaving of atomic model steps, not implementation linearizability or weak-memory proof; no actual frame layout, allocator calls, concrete captured resource destructor, multi-frame handler search, concurrent pin acquisition, or real backend execution. Stale-ack and cross-context mutants are injected abstract transitions, not implementation-level attacks. The model counts capture destruction but does not execute destructors. One recovery record per context, finite generations, no proof of unbounded liveness. No backend may be promoted from NOT_VERIFIED using these results.
