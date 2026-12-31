# Compiler and runtime observability research capture

Status: DRAFT / RESEARCH CAPTURE. No implementation or parity claim.
Coordinates with the atto-roadmap dreaming series
[runtime-observability](https://github.com/atto-lang/atto-roadmap/blob/docs/semantic-debugging-vision/dreaming/runtime-observability.md),
[observability-layer-architecture](https://github.com/atto-lang/atto-roadmap/blob/docs/semantic-debugging-vision/dreaming/observability-layer-architecture.md),
[runtime-metrics-catalog](https://github.com/atto-lang/atto-roadmap/blob/docs/semantic-debugging-vision/dreaming/runtime-metrics-catalog.md) and
[compiler-optimization-telemetry](https://github.com/atto-lang/atto-roadmap/blob/docs/semantic-debugging-vision/dreaming/compiler-optimization-telemetry.md).
This capture records which concepts from the 2026 observability research could
later become atto-spec contracts, and which should stay non-normative.

## 1. Concept inventory and disposition

| Research concept | Candidate home | Disposition |
|---|---|---|
| Four-signal model (metrics, traces, logs, profiles) with correlation | spec contract | Normative-worthy: correlation keys are externally visible behavior |
| Five-layer observability architecture (instrumentation / collection / signal / analysis / presentation) | spec architecture note | Structural guidance; likely `architecture/` once stabilized |
| Compiler-inserted instrumentation (otelc-style) vs runtime hooks vs eBPF vs manual SDK | spec contract + backend notes | The instrumentation *policy* is contract material; probe mechanics stay backend-specific |
| Logical execution context vs OS threads | spec contract | Highest-value candidate: context must survive await, mailbox delivery, migration and carrier change |
| Runtime metric families (actor/scheduler/GC/JIT) | semantic conventions | Vocabulary proposal; per-family qualification, never inferred from shared names |
| Adaptive sampling, cardinality ceilings, telemetry escalation | spec contract | Externally visible guarantees (decay windows, drop accounting) are contract material |
| OTel Profiles as fourth signal | tracking item | Maturity watch; do not build a proprietary profile format without demonstrated need |
| Compiler optimization records + Build A/B regression playbook | spec contract + tooling | Record schema is cross-backend contract material; playbook is tooling guidance |
| Observability as compiler/runtime subsystem with standard export interface | architecture decision | Shapes where telemetry lives, not what it means |

## 2. Contract candidates worth promoting first

1. **Context propagation guarantee**: a trace/span context attached to a logical task, actor message or continuation remains valid across suspension, delivery, migration and carrier change; OS-thread-local state is explicitly not the correlation key. Propagation, sampling, baggage limits and trust boundaries are part of the guarantee.
2. **Identity vocabulary**: stable, versioned IDs for build, compiler, target, module, function, generated-code region, runtime instance, TenantVM, actor incarnation, task/continuation and message — never raw pointers as primary identity.
3. **Telemetry health semantics**: dropped events, sampling bias and probe attach status are reported, not hidden; a backend reports capability and data quality rather than implying parity.
4. **Tenant isolation of telemetry**: collection, querying, export, retention and redaction honor tenant boundaries; cross-tenant raw traces, heap data and baggage require explicit authorization.

## 3. Non-normative residue

The illustrative metric catalog, the collection-mode table (baseline / sampled / escalated / ring-buffer) and the regression-analysis playbook are guidance, not contracts: they may change with backend experience without breaking any guarantee. The roadmap dreaming series owns them until promotion.

## 4. Qualification posture

Any future contract in this area qualifies per backend (Rust, LLVM, Cranelift, Java/Graal, .NET, JS, Wasmtime, Forge, HDL, mini) with VERIFIED / PARTIAL / FAILED / NOT_EXECUTED / UNSUPPORTED / NOT_IMPLEMENTED reported separately per capability. A shared vocabulary proves nothing about instrumentation equivalence.

## References

- https://opentelemetry.io/ (signals, OTLP, semantic conventions)
- https://opentelemetry.io/docs/specs/otel/profiles/
- https://opentelemetry.io/docs/zero-code/go/compile-time/ (otelc)
- https://opentelemetry.io/docs/zero-code/obi/ (eBPF instrumentation)
- https://llvm.org/docs/Remarks.html and https://llvm.org/docs/LLVM-advisor.html
- https://v8.dev/docs/trace, Java Flight Recorder, .NET EventPipe, Go execution tracer, Perfetto