# Verification profiles v1 (proposal)

**Status: proposal. Profile names and requirements below synthesize vocabulary that already
appears across the spec — the Verified Core profile
([implementation coverage](verified-core-implementation-coverage.md)), the "strict verified
profile" (`language/checked-error-regions-v1.md`), hard/soft real-time profiles
(`spec/10-dop-and-realtime.md`, `spec/25-receive-invocation-stacks.md`), and linkage profiles
(`language/package-linkage-profiles-v1.md`). No single document currently defines the
qualification ladder, so claims are re-explained ad hoc per spec.**

## Purpose

A verification profile is a build-time qualification level. It names which obligations must be
discharged, which evidence axes count, and what a compiler/runtime may promise. Profiles are
selected per build, recorded in the build receipt, and never mixed silently: an artifact carries
exactly one profile.

## Profiles

### P-STD Standard

- Default development profile. Diagnostics and conformance cases execute; no proof obligations.
- Promises: type-correct execution within declared effects. No allocation, latency or proof
  bounds.

### P-STRICT Strict

- Standard plus fail-closed admission: missing, refuted, stale or unapproved obligations reject
  the build instead of downgrading (mirrors the strict-build wording in
  [implementation coverage](verified-core-implementation-coverage.md)).
- Promises: everything the strict checker admits, with negative controls in the corpus.

### P-VERIFIED Verified

- Strict plus the Verified Core foundations with proof receipts bound to exact source, toolchain,
  target and artifact identities; independent verifier checks each receipt.
- Promises: preservation for the admitted fragment, exactly-once settlement, checked arithmetic
  and effect order — per foundation, as named in the coverage record. No promise beyond the
  admitted fragment.

### P-RT Real-time

- Verified plus bounded allocation, bounded reclamation, bounded queue/admission costs and
  preallocated storage on qualified paths; hard-real-time claims additionally require bounded
  guard cost and zero runtime compiler invocation (see `language/pointer-aot-safety-v1.md`).
- Promises: latency-qualified behavior under the declared budget; soft versus hard is named per
  backend as in `spec/10-dop-and-realtime.md`.

### P-CRIT Critical

- Real-time plus the qualification evidence ladder: authenticated CI retrieval of source trees,
  executed-step receipts, mutation controls, and independent replay of solver and compiler at the
  exact head. Single-maintainer or unattested runs do not qualify (mirrors the carrier/mirror
  discipline in the coverage record).
- Promises: the full verified-core contract with attested, replayable evidence; every claim
  traceable to an executed artifact.

## Rules

1. **Monotone ladder.** P-CRIT implies P-RT implies P-VERIFIED implies P-STRICT implies P-STD for
   the same source and target. A backend may qualify a higher profile on one fragment while
   remaining lower elsewhere; qualification is per fragment, never global by assumption.
2. **No silent reclassification.** Changing a build's profile changes its receipt; existing
   profiles are not reclassified by edits elsewhere (`language/actor-scheduling-policy-v1.md`
   already states this rule for scheduling policy).
3. **Linkage orthogonality.** Profiles compose with, and do not imply, linkage or execution
   profiles (`language/package-linkage-profiles-v1.md`). Sealed AOT and hard-real-time default to
   static linkage; that is a composition rule, not an identity.
4. **Evidence per axis.** Each profile requirement maps to a receipt evidence axis (host-witness,
   compiler-guest, differential-guest, model-proof, emitted-ir, translation-validation,
   implementation-refinement). NOT_EXECUTED axes never count toward a profile claim.

## Open work

- Per-backend qualification matrices (which fragment, which profile, which head) do not exist
  yet; the coverage record is the seed.
- Tooling should reject a receipt whose profile label disagrees with its evidence axes.