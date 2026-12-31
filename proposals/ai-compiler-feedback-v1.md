# AI compiler feedback v1 (normative proposal)
AI attribution: OpenAI GPT-6.2 Sol. Extends #719 and #1063.
- AF-01: Every query MUST identify a coherent immutable workspace revision, compiler identity and semantic configuration. Results from older revisions MUST NOT be represented as current.
- AF-02: Track positive and negative resolution dependencies, signatures, bodies, ownership, effects, capabilities, layout, actor protocols, generic instantiation and compile-time inputs. Unknown dependencies require conservative invalidation.
- AF-03: Incremental diagnostics and accepted executable behavior MUST agree with clean compilation under identical inputs.
- AF-04: Speculative patches MUST use isolated overlays; cancellation or failure MUST NOT publish partial results. Commit requires expected base revision.
- AF-05: Machine diagnostics MUST include stable code, severity, revision, source span, causal spans and optional candidate repairs; repairs are not guarantees.
- AF-06: Per-check states: PASSED, FAILED, PENDING, UNSUPPORTED, NOT_EXECUTED. Partial checks cannot authorize executable publication.
- AF-07: Preserve full AOT, ownership, effects and capability safety; no interpreter or mandatory tracing GC.
- AF-08: Bound retained snapshots and cache resources; reclaim retired revisions after leases end.
## Protocol
JSON-RPC methods: snapshot, apply_patch, check, type_of, can_move, can_borrow, can_send, affected_tests, explain_dependency, cancel. Every response carries revision and check coverage. Source spans use UTF-8 byte offsets with explicit file identity.
## Acceptance
Clean/incremental differential diagnostics and real AOT guests; stale, cancelled and corrupt cache negative controls. Latency targets are benchmark objectives, not semantic exceptions.
