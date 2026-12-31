# Unified contract IR v1

Status: DRAFT, dependent on design proposals #571, #572 and #573. No implementation or parity claim.

## Architecture

Extend unified-inferred-effects-v1.md with a backend-neutral contract record. Keep five independent dimensions: logical/physical layout, required authority, inferred may-effects, required guarantees, and resource budgets. Existing ownership and failure semantics remain authoritative. No new surface syntax is ratified here.

## Semantic record

Each exported callable or aggregate has a stable nominal identity, schema version, source digest, dependency identities and target profile. Callable records carry parameter and result types, ownership modes, effect upper bounds and inferred rows, required capability classes, guarantee predicates with typed parameters, and resource bounds with units. Aggregate records carry logical field identities and a separate physical layout descriptor. Unknown, absent and empty are distinct states. Unknown never satisfies a required bound. Runtime authority tokens and secrets are never included in metadata.

Canonical encoding must specify field ordering, integer encoding, normalization and duplicate rejection before a shared digest is standardized. Until then no cross-backend byte identity is claimed. Reject unknown mandatory schema fields and incompatible versions; optional extensions cannot weaken checks.

## Admission pipeline

Resolve names and types, construct ownership-checked CFG/MIR including exceptional and cancellation edges, infer transitive effects, validate authority requirements, calculate checked layout geometry, discharge guarantee and budget obligations, then lower. Recheck generated helpers and link-time dispatch closure. An optimizer may change physical representation only with preservation of logical behavior and applicable ABI constraints. Runtime checks remain mandatory where static proof is insufficient.

## Composition

Overrides cannot widen promised effect bounds or required authority, weaken guarantees, or exceed promised resource limits under the same preconditions. A caller must satisfy callee preconditions. Generic specialization and closure conversion preserve contracts. Unknown dynamic targets fail strict admission. Hot replacement must revalidate dependent receipts and live layout compatibility before publication.

## Evidence

Each obligation records predicate version, exact source/compiler/runtime/dependency identities, target, assumptions, checker identity, result and evidence kind. Static proof, runtime enforcement, bounded model checking, measurement and trusted assumptions are distinct. A bounded model is not an unbounded proof. Missing or stale evidence fails required admission. Backend reports must distinguish unsupported, rejected, executed and verified; host-only tests do not establish guest execution.

## Conformance matrix

Initial shared cases:
- CONTRACT-001: absent versus empty versus unknown effect rows.
- CONTRACT-002: override cannot widen effects or authority.
- CONTRACT-003: override cannot weaken guarantees or exceed budgets.
- CONTRACT-004: layout geometry overflow rejects before allocation.
- CONTRACT-005: cleanup and generated helpers contribute effects and cost.
- CONTRACT-006: capability requirements survive closure and generic lowering.
- CONTRACT-007: stale dependency receipt invalidates admission.
- CONTRACT-008: incompatible live layout rejects hot replacement.
- CONTRACT-009: unsupported mandatory schema version rejects.
- CONTRACT-010: measured evidence cannot satisfy a static-proof-only obligation.

Run identical semantic fixtures on Java, LLVM, Forge, Cranelift, Rust, .NET, Wasm, JS and HDL where applicable. Explicitly record target exclusions; do not count them as passes. Start with a reference schema and validator, then formatter/parser fixtures, then compiler metadata exporters and differential guest execution.

## Formal obligations

Model effect and authority sets as separate partial orders; prove override refinement is transitive. Model guarantee predicates as implication under explicit preconditions; do not assume arbitrary predicates decidable. Model budgets with checked nonnegative quantities and explicit composition rules for sequential, parallel and recursive execution. Model layout preservation as a relation between logical values and physical stores. Check counterexamples for unknown summaries, stale receipts and incompatible overrides.

## Open decisions

Canonical wire encoding, stable identity scheme, predicate registry, budget composition for concurrent tasks, and source grammar remain review decisions. This draft does not alter existing syntax or authorize implementation shortcuts.
