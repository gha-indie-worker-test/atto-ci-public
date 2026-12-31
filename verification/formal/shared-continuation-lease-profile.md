# Shared-capacity continuation lease proof profile

This optional profile models a **single shared physical credit pool** for queued continuation tickets, claimed executions and external retained executions. It complements rather than replaces the separate-external-pool model in `bin/continuation-external-credit-retirement-v1.mjs`. Backends with separate quotas must declare those separately and cannot claim this shared-capacity profile without an actual mapping.

Reference: Forge PR #45, commit `838236995ce1961b500eb869057ec4d99a8bf90a`, model Git blob `f95e64784987e3679a013ed77512ba9d8e1d7e38`. The same bytes and mutation replay are vendored here for independent conformance qualification.

| Obligation | Expected result |
|---|---|
| Inductive shared capacity and generation bounds | UNSAT |
| STOP clears pending but retains execution credit | UNSAT |
| No generation advance while execution remains | UNSAT |
| Stale admission, claim and advance stutter | UNSAT |
| Full pool rejects new registration and external retention | UNSAT |
| Claim converts pending credit without increasing total | UNSAT |
| Valid release changes only execution count by one | UNSAT |
| Denied operations stutter | UNSAT |

Four SAT controls and five deliberate model defects prevent vacuous success. Authentication of tickets and leases and serialized transitions are assumptions, not proved facts. Identity exhaustion, physical free, mutex linearizability, scheduler fairness and production implementation refinement require separate evidence. The reference model omits ticket identity exhaustion; it is a safety abstraction, not a complete admission oracle.

Backend status: Java, Rust, LLVM, Cranelift, .NET, Wasm, JS, Forge, Wasmtime all **NOT_VERIFIED** for production refinement of this specific profile. A model pass does not change that status. Use real compiler/runtime tests, exact source and model hashes, and explicit actual API mappings for each applicable backend.
