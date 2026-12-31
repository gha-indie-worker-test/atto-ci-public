# Actor allocation invariant proof and receipt interleavings v1

The QF_LIA proof models nonnegative signed-64 capacity, actor heap/mailbox charges, peer aggregate and shared charges. Six UNSAT obligations: admission equivalence, subtraction and addition representability, refund preservation, retirement conservation, shared reservation cap, serialized reservation cap. Three SAT controls: split-category cap, stale admission, over-refund. Actual Z3 4.13.3.0 shared-library execution yielded six UNSAT and three SAT; exact SMT Git blob 571be0dadf8c69e0c643f22231dbb9d332da1ea5.

The finite reference explores all reachable abstract states and enabled/disabled edges for two unique receipts, weights 1–3, capacity 0–4, one actor lifetime. Prepare is a snapshot only. Commit rechecks liveness and capacity at an abstract atomic transition; refund consumes an accepted identity exactly once; retirement clears accepted charges. A separate phase-derived oracle compares full state and operation outcome. Actual authoring V8 transcript:

```json
{"states":1453,"edges":10171,"denied":8050,"retirements":785,"mutants":{"staleAdmission":52,"doubleRefund":676,"retireLeak":276,"reviveRetired":234}}
```

The finite model checks interleavings of atomic operations, not invocation/response histories of actual concurrent runtime threads, memory ordering, ABA across multiple actor incarnations, or production linearizability. The solver proof assumes valid initial accounting and atomic transitions; it is not machine-code verification. Runtime implementation correspondence, guest execution, AOT and cross-backend evidence remain unverified. The original unit and weighted references remain unchanged.
