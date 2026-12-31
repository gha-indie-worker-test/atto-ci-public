# Vow research note: nonvacuous verification obligations

Status DRAFT / NOT_EXECUTED. Directly answers [research issue #637](https://github.com/atto-lang/atto-spec/issues/637), complements #271 and the existing CBC/CBA verification initiatives, including atto-common-source#317 and atto-platform-conformance#158. Inspiration: [Vow](https://vow-lang.com/). Reuse existing contract/refinement surface (#579/#582/#583 and gradual verification #424/#425); no new syntax or second solver framework proposed.

## Direction
Separate well-typed contract, satisfiable precondition, reachable obligation, verified implication and runtime check. For each function verify precondition feasibility (or explicitly documented uninhabited domain), postcondition for all modeled reachable normal returns, and declared exceptional/termination behavior separately. A contradictory requires clause cannot produce an ordinary verified badge; an unreachable assertion is flagged with provenance. Absence of a bounded counterexample is bounded evidence, never a universal theorem. Unknown, timeout, unsupported and counterexample are distinct.

## Build parameters and proof provenance
- Reuse existing profile selection: optional gradual checking may emit checked runtime guards only where allowed; strict requested verification refuses unresolved obligations. Never silently downgrade or interpret solver errors as success.
- Pin normalized typed IR hash, source tree, target/profile, contract and dependency digests, solver version/options, bounds, integer overflow model, memory/alias assumptions and proof/checker version. Invalidate on any relevant change. Counterexample replay must use matching semantics.
- Start with pure checked i64 arithmetic and bounded loop contracts; expand to actor protocol invariants (linear completion, terminal uniqueness, generation), not full distributed liveness. Verification itself cannot grant permissions or waive ownership.

## Acceptance
V01 satisfiable precondition and valid withdrawal example; V02 false postcondition concrete counterexample; V03 contradictory precondition vacuity; V04 unreachable assertion reported; V05 overflow edge; V06 loop bound clearly labeled; V07 solver unknown/timeout strict build fails; V08 allowed gradual runtime guard; V09 proof-cache stale dependency rejected; V10 exceptional path contract; V11 differential checked guest counterexample replay; V12 actor completion invariant finite model. Route evidence through current canonical CBC/CBA schema, not a new registry. Independent theorem/proof check and guest execution tracked separately. All unexecuted.
