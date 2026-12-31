# Grouped borrowing research RFC

Status DRAFT / NOT_EXECUTED. Inspired by [Valen](https://github.com/valen-lang/valen). Investigate groups as proof objects for related borrows, not adoption of another language's aliasing semantics. Extend [field-sensitive borrowing](../language/field-sensitive-borrow-effects-v1.md), [effects/lifetimes](../spec/23-effects-and-lifetimes.md), #274 and #624; coordinate with atto-borrow-checker.rs and conformance #211. Distinct from snapshot generation loans in #624.

## Direction
Represent group membership in typed MIR as compiler-proved canonical allocation roots, disjoint projected places, loan IDs and common scope/lifetime constraints. A group is not an owner, new actor domain, or permission escalation. Existing exclusive rule remains: at most one mutable access to overlapping storage; multiple readers can coexist. Grouping multiple disjoint mutable fields can reduce repeated analysis and express their joint retirement. Do not allow arbitrary aliased mutable references merely because they share a group. No new surface keyword until a use case cannot be expressed with existing borrow!/borrow! mut.

## Parameters
Initial experiment: lexical scope, closed-world nominal field projections, statically known root and pairwise disjointness; no dynamic-index proof, FFI, interior mutability, overlapping layout, suspension or cross-actor transfer. Bound group size and verification work; unknown projections overlap conservatively. Group retirement releases only members actually proven dead; owner cannot move/drop until all relevant loans retire. Group proof cannot authorize access through sealed actor state outside critical scope.

## Acceptance
G01 disjoint sibling mutable loans; G02 overlapping root/field rejection; G03 aliases with distinct names same root rejected; G04 read and unrelated write positive; G05 dynamic indices conservative; G06 early member retirement with other live loan; G07 move/drop root blocked; G08 branch join/defer cleanup; G09 escaping group/capture/suspension denied; G10 actor domain/critical scope denial; G11 proof invalidated on layout change; G12 baseline canonical checker equivalence on non-grouped cases. Implement research oracle only after semantic review; measure compile-time benefit separately and compare exact guest verdicts later. No claim of Rust compatibility or new aliasing guarantee.
