# RFC: `define layout` — named physical data layouts

**Status: DRAFT / source-design proposal.** This document proposes source syntax and static semantics. It does not claim parser, formatter, compiler, runtime, or backend support.

## Summary

Add a named `define layout` declaration that describes a physical representation for an existing logical record/struct/collection type. The logical type remains the authority for field names, types, ownership, identity, equality, mutation and destruction. A layout is a representation policy, not a new structural type and not a promise of speedup.

This proposal extends the existing data-layout and aliasing rules in [chapter 10](../spec/10-dop-and-realtime.md), the ownership rules in [chapter 04](../spec/04-ownership-and-memory.md), and the existing named-generic layout direction. It does not replace the existing `inverted` compatibility contract or silently reinterpret it.

## Proposed grammar

Illustrative candidate syntax:

```atto
define layout ParticleSoA for Particle as
    representation SoA
    alignment 64
end

define layout ParticleAoSoA for Particle as
    representation AoSoA
    lanes 8
    alignment 64
end

define layout ParticleGroups for Particle as
    representation SoAoS
    groups [
        [x, y, z],
        [velocity, mass]
    ]
end
```

The initial representation vocabulary is `AoS`, `SoA`, `AoSoA`, and `SoAoS`. The parser must treat `layout` as contextual to `define layout` until a separate keyword admission decision is made. Layout declarations are immutable compile-time declarations; they cannot execute code, allocate storage, or acquire runtime permissions.

A use-site spelling is intentionally left as an open grammar decision. Candidates include a named generic argument such as `Array<Particle, layout=ParticleSoA>` or a declaration-site storage annotation. The implementation must not accept multiple spellings with divergent semantics.

## Semantic rules

1. **Logical identity is unchanged.** A `Particle` remains a `Particle` regardless of physical layout. Layout changes must not alter nominal typing, field access meaning, pattern matching, serialization schema, ownership rights or observable drop order.
2. **Layout identity is explicit in physical ABI metadata.** A compiled specialization records logical type identity, layout declaration identity/version, target profile, alignment, field offsets, stride, tile width and field-group partition. FFI and persisted storage must opt into a concrete ABI version; no implicit layout-dependent wire format.
3. **Checked geometry.** All sizes, offsets, strides, padding, alignment and capacities use checked arithmetic before allocation. Overflow, unsupported alignment, invalid tile widths and invalid field partitions are compile-time diagnostics where statically known, otherwise fail before storage publication.
4. **Ownership and aliasing remain authoritative.** Borrow places are mapped to physical cells/ranges. Mutable overlap is rejected at the logical-cell level and widened to the declared write granule where vector/tile stores touch neighboring rows. A layout cannot create additional mutable aliases or weaken actor-state isolation.
5. **Drop and exception safety.** Initialization and destruction order is deterministic and independent of layout. Partial initialization rolls back only initialized elements; a failed bulk operation cannot publish a partially initialized collection.
6. **No hidden representation conversion.** A conversion between layouts is explicit, ownership-checked and accounted for in allocation/copy effects. The compiler may eliminate it only with a semantic-equivalence proof.
7. **Target specialization is not a semantic fork.** A target may select a different physical layout only when the specialization preserves the logical contract and the build records the effective representation.
8. **No performance guarantee by annotation.** A layout name is not evidence of cache efficiency, SIMD execution, NUMA locality, or speedup. Those require benchmark receipts and target-specific measurement.

## Static diagnostics

The compiler should reject:
- unknown fields, duplicate fields or omitted fields in a SoAoS partition;
- non-power-of-two or out-of-range AoSoA lanes (initial maximum 1024);
- invalid alignment or overflowing geometry;
- a layout attached to an incompatible logical type;
- a mutable borrow whose physical write granule overlaps another live writer;
- a conversion that would duplicate unique ownership or escape a region lifetime;
- unsupported target/layout combinations without an explicit diagnostic.

## Verification and conformance plan

Add versioned positive and negative fixture families:

- `LAYOUT-LOGICAL-IDENTITY-001`: all layouts preserve logical type checking and field semantics.
- `LAYOUT-GEOMETRY-001`: checked offsets, alignment, stride and overflow.
- `LAYOUT-SOA-PROJECTION-001`: field-wise scans and row-wise reads produce identical values.
- `LAYOUT-AOSOA-GRANULE-001`: overlapping vector/tile writes are rejected.
- `LAYOUT-SOAOS-PARTITION-001`: exact field partition and duplicate/missing-field negatives.
- `LAYOUT-DROP-ROLLBACK-001`: partial initialization and deterministic destruction.
- `LAYOUT-CONVERT-OWNERSHIP-001`: explicit conversions preserve move/copy/borrow rules.
- `LAYOUT-ABI-IDENTITY-001`: ABI metadata pins layout version and target profile.

Every backend must run the same logical fixtures. Physical offset goldens are compared only for backends that claim the same layout ABI. Unsupported targets must report `UNSUPPORTED`, not silently fall back.

## Compatibility and sequencing

This is additive and does not change existing default AoS behavior. Existing `inverted` declarations remain governed by chapter 10 until a separate migration decision maps them to named layouts. The first implementation stage should parse and type-check declarations, emit stable layout metadata, then add one layout at a time with positive and negative guest tests. Optimizer-driven layout selection comes later.

## Open questions

- Choose exactly one use-site grammar and formatter form.
- Decide whether layout declarations are permitted for arrays only, all aggregates, or a restricted initial set.
- Define whether alignment values are portable constants or target-profile constraints.
- Decide whether a layout can compose named field groups or refer to another layout.
- Specify versioning and persistence compatibility for public layout ABIs.
- Define how hot-loaded code may evolve layout metadata without invalidating live instances.

## Physical storage and migration proof obligations (proposed refinement)

Reconcile with collection storage PR #474 and recursive layout/graph wire contracts. Check the entire allocated extent, including tail padding, partial tiles, metadata and alignment rounding; a zero-sized logical element still has an initialized-slot lifetime. Padding and inactive lanes are not logical values and must not be exposed by serialization or observed by guest reads. Vectorized stores must preserve all live neighboring cells and must not access beyond the admitted physical extent.

Relocation requires exclusive ownership or a proven compatible loan set, checked peak allocation reservation, and a single publication boundary. Before publication failure preserves the old descriptor and live elements; after publication retire old storage exactly once. Hot upgrade must pin the layout version for live values and continuations until retirement or an explicitly admitted migration. No implicit reinterpretation of persisted or FFI data.

Target cases (NOT_EXECUTED): zero extent, partial final tile, alignment rounding overflow, padding-independent serialization, overlapping physical write granules, peak-budget rejection, cancellation before publication, and old-generation continuation retaining its layout. These obligations extend existing rules without selecting a new use-site spelling or asserting backend support.
