# Contextual has patterns — structural composition candidate

Stacked on [#475](https://github.com/atto-lang/atto-spec/pull/475) and [#469](https://github.com/atto-lang/atto-spec/pull/469). Owner direction 2026-12-03: support both is and has for patterns; has for composition/structural matching. Exact surface and initial restrictions below are engineering proposals, not an existing compiler capability or ratified public ABI.

## Distinguish relationships

- `is T`: existing resolved type test (including existing explicit structural `is ~T` and established ADT is forms).
- `implements I`: existing nominal interface witness.
- `has field`: contextual presence of a named, accessible declared instance data field.
- `has (field: pattern, other: pattern)`: conjunction of named readonly field constraints, permitting extra fields. Each constraint applies to the *immediate* field, never a search through the object graph.
- `on e`: existing value comparison; `Some(v)`, `None`, and stored Pattern arms remain distinct.

```atto
const Pattern engine = has (engine: is Engine);
const Pattern ready = has (ready: on true);
const Pattern composed = has (engine: has (ready: on true));

match<int> first vehicle over
    composed -> 3,
    engine -> 1,
    ready -> 2,
    _ -> 0
end
```

The ordered example illustrates syntax only; its admitted subject domain must permit each arm to be reachable. Do not introduce an automatic priority mode. For a guaranteed live ordered example put the most specific proven case first. Ordinary match still requires disjointness/exhaustiveness. A mere has field is a presence test, not a type conversion, getter invocation, truthiness test or lexical binder. Presence of a field holding None is not absence. has T without explicit member syntax does not mean existential search for a component of type T; spell has (component: is T). General conjunction/disjunction operators on Pattern values, recursive graph queries, methods, optional fields, dynamic map keys, computed field names, and mutable extraction are separate proposals.

## Grammar and existing structural contracts

Initially contextual has in pattern-expected construction and match arm position, not a global reserved keyword change. Preserve ordinary identifiers named has elsewhere; an already-resolved bare Pattern named has must remain usable. Parse has followed by an identifier or parenthesized nonempty labeled constraints only in the applicable pattern context. Duplicate labels, empty group, ambiguous names, unresolved/unsupported patterns and named lexical captures inside stored descriptors reject. Existing on/legacy structural forms are not removed; use the same typed member witness as [structural-member-witness-v1](structural-member-witness-v1.md), [structural-modifier-safety-v2](structural-modifier-safety-v2.md), and [structural-tilde-v1](structural-tilde-v1.md). The open readonly field subset does not implement every structural type/member obligation. Do not equate `has (field: _)` with `is ~T` generally. First slice is statically closed Record/Struct and fixed public class fields; finite union with missing field may be admitted only after proven shape-specific access. A denied/private/unsupported member or invalid owner/layout is not ordinary absence.

## Lowering

Dedicated resolved HasFields node; validate subject domain, field names, nominal actual layout, access and immutable/readonly lifetime before typed projection. No getter, method, host reflection, dynamic nominal reinterpretation, map-key inference, actor state inspection, implicit move/copy or capability grant. Validate the root before projection. Evaluate the subject and a reached descriptor once. Evaluate named constraints in source order; test presence before value read; presence-only and wildcard need no field read. Stop after first mismatch or checked failure; distinguish actual missing admitted field (miss) from invalid descriptor/provenance/bounds (checked failure or compile diagnostic). No projection across mismatched union layout. Nested has uses checked typed immediate projection; bounded depth/size and no cycles in descriptor plans. Match guards and scoped loans retain existing semantics; no stored descriptor can inject a binder. Conjunction uses lower/upper bounds from #469; unknown shape does not prove coverage, overlap or exhaustiveness. Presence is not absence of errors.

Static has patterns lower to direct layout-specific tests and may require no allocation. Local fixed arrays of descriptor values may be inline in an invocation frame; escaping owned backing in the actor-local heap under #475. Use actual resolved allocation-root authority with compact Ref32/Handle32 as appropriate; no independent interior refs, heap promotion of borrowed field, host GC boxing, or mandatory JIT. Account for parked frame reservations. Existing #25/#27 actor contracts govern lifetime and quota.

## Verification and parity

The finite companion covers two fields with absent, int 0, int 1, bool false, and present None; five constraint kinds; all single and ordered two-distinct-field patterns; valid/invalid root. Independent truth table and event oracle verify match, miss, fault, presence and projection ordering; four mutants test root, absence, no-read presence, and conjunction. This is host model only, not grammar, field layout, visibility, lifetime, nested recursion, guard or actual compiler refinement.

Required compiled guest positives: presence and present None, direct/stored has, two constraints, extra fields, nested composition, nominally unrelated compatible readonly shape, subject once, source-ordered miss, existing is/implements/structural syntax. Negatives: private/sealed actor state, getter/method as field, duplicate/empty/malformed labels, wrong type, missing required shape, stored binder, invalid lifetime, unknown overlapping ordinary arms, invalid index/provenance (no fallback), unsupported map/recursive shape. Require exact compiler head/tree, guest outcome and no artifact on compile failure, no hidden allocation, explicit diagnostics. Java, Rust, LLVM, Forge, Wasm, .NET, Cranelift and JS each NOT_EXECUTED for this new surface.

The companion SMT file `tests/has-structural-projection.smt2` (blob `63a0724d0c20c1729dc958fe30455c6776d313ee`) states six abstract counterexample obligations and three SAT negative controls for checked projection, fault separation, presence-only testing, absence, conjunction bounds and prior mismatch. This is pointwise Boolean composition over admitted facts, not a proof of actual layout, control flow, owner validation, code generation or concurrency. Solver replay required; do not claim an unexecuted obligation as passed.
