# Typed AI inference v1 — draft design target

Inspired by [BAML](https://github.com/BoundaryML/baml). No new grammar is proposed. Existing schema-contracts-migrations-v1, ownership, effect and AOT rules remain authoritative.

## Contract
- Inference is nondeterministic and potentially suspending, allocating and network-effectful. Local providers need not have network authority. Never admit inference as pure merely because its output type is known.
- Generate finite schema descriptors from admissible serializable types at build time; reject pointers, live capabilities and borrowed resources that cannot cross the boundary.
- Distinguish raw bytes, structurally decoded Predicted<T>, predicate-checked Validated<T,P>, independently evidenced Verified<T,Source>, and proposition-specific Proven<P>. These are candidate type names, not new syntax. No implicit assurance escalation; evidence is bound to value, predicate, source and version. Proof is not a mandatory next stage of verification.
- Strict decoding rejects malformed, duplicate or ambiguous fields; recovering decoding permits only bounded, documented structural repairs with provenance, never fabricated facts. Unknown fields and coercions require explicit policy.
- Partial stream values are distinct from complete values; revisions and terminal states are explicit. No incomplete value may satisfy a complete-value contract.
- Tool proposals are untrusted data. Validate schema, caller authority, effect, budget and destination at execution; model output cannot mint authority. Side-effecting tools need explicit idempotency/reconciliation policy.
- Preserve actor heap isolation, stackless suspension, bounded allocation, cancellation cleanup, deadlines and backpressure in both scheduling modes. Sealed AOT must not require runtime code generation or unbounded reflection.
- Prompts are typed templates with explicit secret handling; interpolated untrusted data never acquires authority. Record schema/model/policy versions and redact sensitive traces.

## Admission
Reconcile with existing assurance, schema, effects and async proposals before adoption. Require positive/negative guest tests, exact-head evidence and independent proof artifacts. No syntax, implementation or parity claimed. Companion work belongs in atto-common-source, atto-platform-conformance and atto-formal-verification.

## V2: typed inference admission and portability (review pending)

This follow-up preserves the first-class schema contract in [schema-contracts-migrations-v1](schema-contracts-migrations-v1.md), the chapter 24 sealed-AOT rules, actor ownership and stackless continuation model. Do not add a prompt keyword or a second async executor. Candidate library names use snake_case for functions and UpperCamelCase for types.

### WP1–4: inference, assurance, schema, prompt
* Provider calls are an explicit nondeterministic external effect. A local provider can omit network authority but still needs suspension/resource admission. Transitive calls and callbacks preserve their declared effects. A pure or non-suspending callback cannot be substituted for a suspending one.
* Predicted, Validated, Verified and Proven are nominal evidence-bearing abstractions. Construction is restricted to trusted decoder, predicate evaluator, evidence verifier and proof checker respectively. Bind evidence to schema version, exact value, predicate/claim and verifier identity. Evidence is immutable and invalidated on mutation. Verification and proof remain independent. A model-provided certificate is untrusted until checked.
* Build finite descriptors from resolved type/schema IR, preserving stable IDs, required and nullable semantics, exact signed widths, discriminants and canonical names. V1 executable preview restricts to closed required string/bool/i64 fields. Refuse unknown shapes, pointers, capabilities and borrowed handles. Dynamic schemas require a separate bounded profile. No JIT, runtime reflection fallback or code evaluation.
* Templates are data with statically resolved slots; interpolation escapes untrusted text without granting authority. Do not automatically serialize secret/capability types. A policy must authorize destination, retention, and redaction before rendering or transport.
* Representative existing forms (the schema metadata preview accepts this lower-case identifier; guest function is independently compiled):
```atto
define schema person as
    string name;
    i64 age;
    bool active;
end
```
```atto
pub fnc process(int age): int { return age + 1; }
```
These examples exercise schema metadata and scalar guest syntax separately. No proposed AI API invocation is represented as currently compilable.

### WP5–10: stream, effects, tools, composition and lifetime
* Strict JSON decoding rejects duplicate/unknown keys, malformed Unicode, wrong numeric widths and trailing bytes. Recovery is opt-in and lists each repair; v1 trial allows a trailing comma only. Missing facts cannot be synthesized.
* Stream notifications carry attempt, revision and provisional fields. A fallback resets the partial view; final result atomically checks complete root, EOF and schema. Bounded buffers, consumer credits and cancellation propagate to the producer. Partial values cannot be promoted by application casts.
* Tools are statically described, scoped to actor/tenant, schema, operation, destination and live authorization. Check permission at dispatch, carry only validated arguments, reserve idempotency key before effects and distinguish uncertain outcome after crash. No exactly-once promise for an uncooperative external service.
* Future/TaskFuture/ActorFuture, Channels, Streams and Rx adapters preserve deadline, cancellation, ownership and error typing. with composition follows existing task semantics. No await in a critical region; suspension uses canonical stackless continuation lowering and releases resources exactly once.
* Account for request bytes, tokens, decoder work, queue credits, retained trace/receipt state and external device resources under one parent budget. Checked arithmetic before allocation, admission before enqueue; release only after ownership ends. Retry/fallback never resets deadline or credit. Keep 4 GiB private heap ceiling; external regions separately metered. Single-thread guest mode must share semantics with multithread mode. No process-GC claim follows from host simulation.

### WP13–15: ecosystem
Model adapters report structured/constrained output support, tokenization, cancellation and local/remote policy. Durable actors checkpoint schema/model digest, committed receipts and resumable state; fence old epochs, reacquire grants and reconcile in-flight external work. Studio consumes redacted trace events and replay receipts; never treats recorded model output as truth or performs tool calls during inspection.

### Rollout
Shared portable contracts, fake providers and 60 target scenarios precede implementation parity. Formal obligations concern the boundary, not factual accuracy. Require authenticated exact compiler+guest receipts per backend/profile and independent review. Host JS uses its own GC and promises: it is a behavioral reference only, and does not certify guest AOT, zero-GC or scheduler semantics.

## Related work and disposition

[Hibernation #940](https://github.com/atto-lang/atto-spec/pull/940) defines between-turn hibernation, dispatch draining, durable ingress quotas and fenced reactivation. WP14 specializes that lifecycle for AI state. In v1, do not hibernate or migrate an in-flight inference continuation; drain or cancel and settle it first. Record uncertain effects separately, and resume only from a committed turn boundary. This document adds data and evidence contracts without changing the hibernation protocol. [Schema contracts](schema-contracts-migrations-v1.md) remain the source of canonical schema IR; no duplicate grammar.
