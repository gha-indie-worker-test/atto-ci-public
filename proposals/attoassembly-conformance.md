# AttoAssembly conformance (draft)
Dependency: https://github.com/atto-lang/atto-spec/pull/1016
Proposed test obligations only; all NOT_EXECUTED.

| ID | Stimulus | Required oracle |
|---|---|---|
| AA-01 | Valid scalar load/store | Canonical encoding and correct values |
| AA-02 | Access beyond end or crossing boundary | Trap before mutation |
| AA-03 | Offset plus width overflow | Reject without wraparound |
| AA-04 | Bulk copy invalid source/destination | No partial mutation |
| AA-05 | Zero-length boundary access | Specified consistent behavior |
| AA-06 | Grow within quota | Zero-filled new memory, preserved old bytes |
| AA-07 | Grow beyond quota or overflow | Failure atomic |
| AA-08 | Relocate memory after growth | No stale host pointer use |
| AA-09 | Access another tenant memory | Denied, victim unchanged |
| AA-10 | Access another actor region in same tenant | Denied absent authority |
| AA-11 | Exclusive borrow and shared immutable borrow | Valid access succeeds; conflicting write rejected |
| AA-12 | Transfer region ownership | Old owner cannot access transferred region |
| AA-13 | Use freed region or stale generation | Rejected |
| AA-14 | Malformed IR or invalid branch target | Validation rejects, no executable activation |
| AA-15 | Forged executable or policy digest | Admission rejected |
| AA-16 | Unauthorized host call or forged handle | Denied without side effects |
| AA-17 | Host call with invalid guest buffer | Denied before host access |
| AA-18 | Optimized versus checked memory accesses | Equivalent behavior; proof required for eliminated checks |
| AA-19 | CPU/memory/mailbox exhaustion and cancellation | Budget enforced, cleanup bounded |
| AA-20 | Guest trap | Other tenants and actors remain intact |
| AA-21 | Checkpoint and restore at different base address | State and logical identity preserved |
| AA-22 | Snapshot with raw host handle or corrupt metadata | Reject or explicit authorized rebind |
| AA-23 | Incremental versus full snapshot | Equivalent restored state |
| AA-24 | Hibernate and reactivate | Memory released, durable state restored |
| AA-25 | Fork | Distinct identity, no unauthorized capability duplication |
| AA-26 | Migration crash and stale source | No dual authoritative activation |
| AA-27 | Compatible hot upgrade | State and continuation contract preserved |
| AA-28 | Incompatible layout or continuation | Explicit migration or rejection |
| AA-29 | Single-thread versus multithread runtime | Same observable contract |
| AA-30 | Repeated actor lifecycle | Bounded retained memory, no tracing GC dependency |
| AA-31 | Unsupported atomics or backend features | Fail closed, no silent fallback |
| AA-32 | Inspect build and activation artifacts | AOT executable; no interpreter or required JIT |

## Evidence and harness
Implement positive and negative fixtures after grammar/encoding approval. Include boundary fuzzing, adversarial malformed IR, host ABI tests, differential optimized/unoptimized execution, resource high-water measurements, crash injection, and independent tenant canaries. Verify compiler/runtime trust boundary and executable provenance. Model memory bounds, ownership transfer, capability non-escalation and migration authority formally; distinguish proof assumptions from runtime observations. Record backend, target, artifact digest, execution mode, exact commands, expected and actual outcomes. Report VERIFIED/PARTIAL/FAILED/NOT_EXECUTED/UNSUPPORTED/NOT_IMPLEMENTED per case and backend. No executable fixtures or CI results are supplied by this proposal.
