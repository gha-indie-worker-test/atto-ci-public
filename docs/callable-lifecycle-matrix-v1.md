# Callable lifecycle qualification matrix

Tracks #2358 and atto-lang/atto-spec#992–997.

Required cases: zero calls with exact-once capture drop; optional calls; repeated consuming call rejected; exactly-once missing branch rejected; escaping borrow rejected; concurrent retirement with active call; late admission rejected; foreign retention; cancellation; evaluation order; optimizer equivalence. Reconcile legacy platform-conformance #745/#739. Each case requires actual guest execution or negative compiler diagnostic; no invented passing evidence.

Draft design only. Exact-diff reconciliation and implementation outstanding. Full AOT, automatic zero-GC reclamation, stackless continuations, actor isolation and both guest scheduling modes required. NOT_EXECUTED.
