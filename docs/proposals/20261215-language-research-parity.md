# Austral, Koka, Pony and D qualification

Status: proposed / NOT_EXECUTED. Tracks #2311.

Canonical proposals: https://github.com/atto-lang/atto-spec/pull/866, https://github.com/atto-lang/atto-spec/pull/867, https://github.com/atto-lang/atto-spec/pull/868, https://github.com/atto-lang/atto-spec/pull/869.

## Required case matrix

| Case | Positive | Negative |
|---|---|---|
| Linear resource | Both branches resolve | One branch leaks; double consume |
| Capability | Narrow delegated authority | Escalation or unauthorized I/O |
| Arithmetic | Explicit checked/wrapping/saturating | Silent overflow in checked mode |
| Effects | Callback row substitution | Undeclared transitive effect |
| Handler | One-shot deterministic resume | Duplicate linear continuation |
| Reuse | Unique allocation, no live loan | Alias or pending device access |
| Actor transfer | Successful move; failed send returns ownership | Sender use after move |
| Immutable sharing | Deep immutable graph | Mutable reachable alias |
| Closure | Safe capture | Escape of actor-local borrow |
| CTFE | Deterministic bounded computation | Forbidden I/O or budget exhaustion |
| Introspection | Canonical layout and serializer | Incompatible schema/layout |
| Allocation | Explicit noalloc path | Hidden allocation in callee |
| Cleanup | Exactly once on success/failure/cancel | Double resolution or early reclaim |
| Trusted boundary | Audited contract | Unsafe escape into restricted actor |
| Fusion | Preserve order and early termination | Reordered observable effects |
| ABI/specialization | Equivalent specialized result | Layout or calling convention mismatch |

## Repository deliverables

Define stable fixture IDs, expected diagnostics and canonical receipts; execute actual guests across all nine compilers.

Report VERIFIED/PARTIAL/FAILED/NOT_EXECUTED/UNSUPPORTED/NOT_IMPLEMENTED per case and target. Do not claim implementation from this document. Preserve full AOT, explicit effects, zero-GC-capable profiles and single/multithread parity.

## Affine/linear resource discipline: stable qualification targets

All cases below are proposed semantic scenarios, not ratified guest syntax. Every case starts NOT_EXECUTED for every applicable profile (Java, Rust native, Rust Wasm, LLVM, .NET, standalone Cranelift, Wasm, JS, Forge, Wasmtime and any active Atto/HDL/realtime profile; record explicit applicability). Positive controls must use the same syntax and resource constructors as semantic negatives.

| ID | Expected | Scenario |
|---|---|---|
| AL01 | Execute | Affine unborrowed buffer discarded; exactly-once legal cleanup |
| AL02 | Reject | Linear obligation discarded at ordinary scope exit |
| AL03 | Execute | Linear commit on success and rollback on failure |
| AL04 | Reject | Double settlement through alias or rebind |
| AL05 | Execute | Non-consuming repeated borrows then one explicit resolve |
| AL06 | Reject | Resolve/move/drop while corresponding loan remains live |
| AL07 | Execute | Both reachable diamond arms resolve or transfer same obligation |
| AL08 | Reject | One reachable arm leaves a linear obligation unresolved |
| AL09 | Execute | Affine partial move followed by exactly-once remaining-field cleanup |
| AL10 | Reject | Linear field hidden in ignored aggregate, Option/Result, container or closure |
| AL11 | Execute | Loop resolves each newly acquired instance or preserves a single obligation across backedge; resolve on exit |
| AL12 | Reject | Loop overwrites or abandons unresolved prior instance |
| AL13 | Execute | Accepted move-only send transfers sole identity; rejected admission returns original |
| AL14 | Reject | Sender reuse after accepted transfer or silently dropped rejection |
| AL15 | Execute | Registered explicit cleanup on early return, exception and cancellation |
| AL16 | Reject | Linear cleanup missing on exceptional/cancel edge or throwing cleanup falsely assumed resolved |
| AL17 | Execute | Cancellation waits for matching authenticated physical completion then settles once |
| AL18 | Reject | Reclamation on request, or stale/duplicate completion consumes a replacement |
| AL19 | Execute | Generic linear container consumed through typed resolver/transfer |
| AL20 | Reject | Unrestricted copy/share/affine conversion erases embedded linear obligation |
| AL21 | Execute | One-shot closure/continuation transfers or resolves captured linear resource |
| AL22 | Reject | Multi-shot continuation duplicates captured linear authority |
| AL23 | Execute | Fenced durable handoff transfers a logical pending obligation to exactly one new incarnation |
| AL24 | Reject | Rehydration clones authority or resurrects stale physical handle |
| AL25 | Execute | Discriminated join resolves only the live variant; unreachable edge ignored |
| AL26 | Reject | Mixed moved/live join consumed without discrimination |

For AL01–26, add canonical .atto positive and negative sources only after grammar and diagnostics are reviewed; pin every exact source blob. Require compile/execute positive outcomes, semantic negative-before-executable-IR receipts, target artifact hashes, actual runner steps, and runtime fault injection for physical cleanup and durable scenarios. Compiler and model evidence are separate. Exercise single-thread and default multi-thread modes when applicable; do not assign UNSUPPORTED based on missing receipts or narrow adapter coverage. Coordinate with spec #866, Rust #2283 and formal verification #116/#121.
