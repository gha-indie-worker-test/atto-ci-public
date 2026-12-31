# Crash diagnostics v1 (proposal, not implementation certification)

Companion to [Atto Theater](atto-theater-v1.md) and [finite crash publication oracle](https://github.com/atto-lang/atto-platform-conformance/pull/1462). No grammar change. Runtime owns bounded diagnostic capture; Director owns supervision. AttoDebugger consumes offline evidence. This adds diagnostic observability, not fault containment or a replacement for authenticated CONTROL terminal notices (atto-spec#460); reconcile legacy fault containment proposal ores-truffle-oreslang/attolang-language-spec.md#64 separately.

## Mandatory semantics proposed

- Caught throw and recovered raise may emit optional events; actor panic attempts bounded supervisor CONTROL admission independently of recording, storage, or export. No actor interception, callback, payload inspection, or allocation is introduced by the emergency path. Never report successful admission or restart from a mere attempt. Distinguish actor incarnation failure from process termination and unknown outcome.
- A portable crash envelope identifies format version, exact executable and semantic map identity, target, runtime instance/boot, actor incarnation (if known), failure class, observed source facts and evidence quality. Unknown fields are explicit, not invented. Causality uses scoped event IDs and loss markers, not cross-machine wall-clock ordering. A missing event never proves absence.
- A diagnostic budget is fixed at startup. Recording uses bounded preallocated memory and no blocking I/O or guest allocation; overflow becomes explicit loss, not unbounded retries. Emergency capture avoids guest locks, callbacks, network and non-signal-safe operations. Platform-specific fatal paths may only record minimal safe evidence; do not promise reporting after SIGKILL, host failure or arbitrary corruption.
- Sections are independently length-bounded and integrity checked. A complete bundle requires all declared required sections and a verified final publication record. A truncated/corrupt record is incomplete or rejected. A logical commit is not a durability claim: qualify write ordering, sync, crash recovery and storage semantics separately. Reject incompatible required versions, duplicate required sections, oversize and integer-overflow lengths before allocating. No embedded paths may cause filesystem extraction or external execution. Exact executable identity mismatch prohibits symbolization.
- Default capture is metadata-only and allowlisted, without raw payloads, guest heap contents, environment, secrets or unrestricted state reads. Raw native dumps are separate explicit permissions with access control, local retention and no auto-upload; do not promise complete redaction of raw memory. Diagnostic privileges never confer actor mutation or remote execution. Failure to record/export must not turn into guest failure.
- Causal reconstruction is not deterministic replay. Replay requires a separate profile recording nondeterministic inputs and scheduling decisions and must declare omissions.

## Target profile matrix (all NOT_VERIFIED)

| Backend | First required executable evidence | Optional target-specific capability |
|---|---|---|
| java | actual actor panic, supervisor admission and sibling progress | JVM/JFR and Native Image symbols separately |
| llvm | native AOT actor panic plus exact source identity | process minidump/core |
| forge | same logical actor failure and generation evidence | native register/stack capture |
| net | Native AOT actor failure | OS minidump |
| wasm | guest trap and actor failure when supported | host/worker metadata, no conventional browser core promise |
| cranelift | native guest actor failure | generated code map |
| rs | native/Wasm guest separately | native panic stack |
| js | actual guest worker/actor failure | source-map-qualified stack |
| hdl | target-supported fault record | hardware trace/registers |
| realtime | bounded fault event, deadline and WCET evidence | watchdog retained record |

Each profile must declare unsupported capabilities. Compare normalized failure class, instance/actor incarnation, exact build, admission outcome and loss/completeness fields; do not compare host-specific raw addresses. Require positive and negative cases: successful panic report, failed recording with independent CONTROL, overflow/loss, interrupted section publication, mismatched build, unknown version, oversized length, and denied raw capture. Separate guest, runtime host, native OS, and model receipts. No PASS from unexecuted CI or fixture-only normalization.

## Proof obligations

Finite model: completion implies required sections, panic does not depend on recorder. Extend to multi-actor bounded recording, weak-memory publication, index widths, generation reuse, crash-prefix filesystem tests, and authorization noninterference. No proof of runtime refinement, delivery liveness or WCET without corresponding assumptions and execution evidence.
