# Design-pattern scalar reference proofs v1

Run `node --test formal/design-patterns-v1/check.test.mjs` and `node formal/design-patterns-v1/check.mjs` with Z3 installed.

Eight exact source fixtures bind hand-translated models of composition, event replay, CQRS, producer/consumer, fold, unfold, bounded retry and backpressure. QF_LIA checks refute violations of exact results, arithmetic domains, bounded induction and rank, and a modeled queue-capacity contract. SAT queries establish non-vacuity and expose deliberately incorrect models. The fold proof is over 0..6; unfold is over 0..3; retry is unrolled to three attempts. Producer/consumer and event sourcing are scalar examples, not concurrency or durable-storage models.

These are independent reference-model obligations, not a proof of source parsing, translation, emitted machine code, general recursion, runtime memory management, zero GC, or complete pattern implementations. Exact blob identity does not prove that the hand translation is correct; review the correspondence. Historical compiler execution remains independent. No successful proof promotes a backend or current CI status.
