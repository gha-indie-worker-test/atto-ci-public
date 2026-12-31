# Stack-local cleanup retirement reference v1

Status: BOUNDED_REFERENCE_EXECUTED, no compiler/runtime refinement evidence.

Companion to atto-spec #512. One execution context, two registration slots, two capture fields per record, two generations. Exhaustive finite-state reachability checks activation after complete initialization, rollback of partial reservation, reverse defer order, defer-before-recover, ordinary throw route search before cleanup, panic/cancellation bypass, separate invocation and destruction, no heap fallback and retirement after cleanup. The generation mutation is a deliberately injected stale-release transition, not a model of a real concurrent lease protocol.

Local V8 execution: 488 states, 599 transitions, 70 free states, 36 rollback edges and 36 states with a recovered route. Six negative mutation controls detected. Re-run with `node bin/stack-local-cleanup-retirement-v1.mjs`.

Limits: abstract sequential transitions; one context, no actual frame bytes, allocator calls, partial-capture destructor effects, nested caller chains, failed recovery bodies, borrow validity, external pins or concurrent cancellation protocol. Catch routing is an abstract nondeterministic decision, not proof of a handler search algorithm. A two-generation model does not prove wraparound resistance. This does not establish liveness, complete exception semantics or emitted-code allocation provenance.

## Backend qualification (all NOT_VERIFIED)

| Backend | Required placement evidence |
| --- | --- |
| java | explicit frame-region allocation and native/managed allocation instrumentation |
| llvm | actual lowered IR and native frame/stack allocation instrumentation |
| wasm | bounded shadow stack, memory high-water and allocator denial |
| forge | runtime stack region and native allocation-denial probe |
| net | unmanaged/AOT frame placement, no implicit boxed cleanup delegate |
| cranelift | emitted stack slots or explicitly retained frame storage |
| rs | actual generated guest, not only host reference code |
| js | guest frame region, separate host allocation claims |
| hdl | bounded hardware storage or explicit unsupported profile |

Each supported backend must execute source-level positive and rejection fixtures, report exact head/tree and artifact identity, and independently test allocator-denial controls. No backend may infer PASS from this model. No syntax or lexical-scope changes.
