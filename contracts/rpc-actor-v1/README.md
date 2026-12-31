# RPC actor unary conformance — proposed qualification plan

Companion to atto-spec #546, atto-rpc #10 and conformance #1456. Not a support declaration. Canonical syntax and diagnostic IDs await specification ratification.

All targets (java, llvm, forge, cranelift, net, rs, js, wasm, wasmtime, hdl) shall report each required case as PASS, FAIL or NOT_EXECUTED, with the exact compiler head, tree, compiler artifact digest, source fixture digest and execution provenance. Unsupported syntax must fail closed; rejection of an unsupported positive case is NOT_EXECUTED, not parity PASS. A model or static check cannot stand in for a compiled guest.

| Case | Required observable behavior |
| --- | --- |
| default_receive | One accepted request, one receive, one marked handler, one settlement |
| explicit_receive | middleware-before, handler, middleware-after, settlement in order |
| deny | no handler after explicit receive rejects |
| fallthrough | no handler after explicit receive returns without forwarding |
| ordinary_data | ordinary DATA retains its normal receive semantics |
| unmarked_helper | no remote operation ID for unmarked helper |
| stable_id | source method reordering does not alter assigned operation ID |
| duplicate_id | compile rejects ambiguous operation mapping |
| double_forward | one handler execution maximum |
| double_settle | one settlement maximum |
| wrong_context | other request cannot forward/settle |
| stale_generation | old capability cannot forward/settle after slot reuse |
| exhausted_generation | no wrap or new allocation at exhaustion |
| wrong_schema | no application admission |
| serialization | borrowed refs, closures and local-only handles cannot cross wire |
| unsupported_target | reject before emitting executable RPC artifact |

## Reference replay

- node models/receive-only-rpc-v1.mjs
- node models/rpc-middleware-forward-v1.mjs
- node models/rpc-forward-generation-v1.mjs
- z3 -smt2 models/rpc-forward-generation-v1.smt2

SMT expected lines in order: unsat, unsat, unsat, unsat, sat, sat, sat, sat. First and fourth are guard-level checks, not inductive runtime proofs. The SAT cases include a valid guard, an unguarded wrap, and two omitted identity guards. The model uses one reusable slot, two callers and bounded epochs, and excludes real capability minting, network authentication, queue progress, cancellation rollback and persistence. No actual backend guest result yet.

First implementation should reuse the existing ordinary actor ingress and IR; no second application entry point and no transport-side direct method dispatch. Backend adapters must preserve request-bound authority and report actual positive/negative guest traces. HDL may explicitly reject unsupported RPC profiles.
