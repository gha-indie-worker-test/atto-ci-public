# CCSC contract rules v1 — candidate, NOT_EXECUTED

Companion to COMPLETE_CALLABLE_SEMANTIC_CONTRACTS.md. Preserve the existing failure accounting in language/pipeline-effect-proof-v1.md and named lifetime proposals in spec/27-inferred-lifetimes.md. Coordinate with atto-spec #1056 (definition-checked generics and coherence); do not introduce a second generic solver. Related backend work to inspect before implementation: atto-source.java #530/#1095, atto-source.rs #179/#963. These are overlap candidates, not completed diff dispositions.

## Canonical contract
A callable has kind fnc/mtd/routine, parameter and return types, receiver/capture modes, phase-indexed effects, required capabilities, ownership/domain constraints, failure classes, invocation and cleanup obligations, determinism and timing guarantees. Each dimension is explicit in the resolved signature: known bound, bound parameter, or unresolved. Unresolved is never equivalent to empty. Public contracts cannot be unresolved. Source annotation grammar and default policy remain separately gated.

Use a may-effect upper bound and separate must-guarantees. Actual effects must be a subset of permitted effects; required capabilities must not exceed the caller's available authority. An implementation must meet all promised guarantees. Ownership and lifetime compatibility use their own rules, not effect-set inclusion. Failure types preserve throws/raises/panics distinction; Result/Option remain values. Handler discharge is typed and limited to the handled effect.

## Analysis algorithm
1. Resolve declarations and callable identities before bodies; reject missing external contracts.
2. Check generic bodies against explicit bounds even if never instantiated; associated types/effects normalize using the same coherence rules as #1056.
3. Build call graph with conservative dispatch targets. For each strongly connected component, iterate finite may-effect sets to a least fixed point; propagate unknown conservatively. Never infer termination or deadline from this fixed point.
4. Compare inferred bounds with declared upper bounds and check must-guarantees independently.
5. For each call, validate capabilities, borrow provenance, ownership transfer and execution domain; an effect bound is not a permission grant.
6. Distinguish construction, execution/poll, await, cancellation and destruction. Preserve worker-side blocking even when caller-side offload only suspends.
7. Emit canonical metadata for callable values, module exports, indirect targets and MIR; verify lowering does not widen effects or weaken guarantees.
8. Reject unsupported contracts before executable emission; report dimension, declaration and originating call chain.

## Proposed diagnostics
CCSC_UNRESOLVED, CCSC_EFFECT_BOUND, CCSC_CAPABILITY, CCSC_DOMAIN, CCSC_GUARANTEE, CCSC_PHASE, CCSC_ABI. Names are candidate identifiers, not established compiler diagnostics.

## Acceptance
Positive and negative fixtures must cover all three callable kinds, recursion, generic definition checking, dynamic dispatch, phase separation, failure handling, cancellation, actor/guest transfers and separate compilation. Host model results are not guest execution. Full AOT and compiler-managed reclamation remain mandatory. AI-assisted proposal; maintainer review required.
