# Gradual formal verification v1 — adoption and soundness contract

**Status:** owner-directed design requirement (2026-11-30): verification is a first-class capability but must be incrementally adoptable in an existing project. Concrete syntax and CLI spelling below are proposals, not ratified grammar or implementation claims. All backend execution remains NOT_EXECUTED for this change.

## 1. Non-negotiable semantic floor

Ordinary checked AttoLang remains a supported default indefinitely. No user is required to annotate every function, module or dependency to start a project. Existing typing, definite initialization, ownership/borrow checking, actor isolation, capability/effect checks and checked arithmetic are not optional. Preserve the existing numeric error identities and evaluation order in [checked i64](../language/checked-i64-arithmetic-v1.md) and [failure semantics](../spec/07-errors-and-failure.md). A proof may eliminate a check only for executions on which it is established impossible to fail; it must not change observable effects, exception ordering or cleanup. No proof annotation grants host authority, makes unsafe code safe, or changes ownership rules.

A verifier runs at build time; AOT artifacts need no solver or GC merely because verification was used. Debug and release modes preserve the same admitted language semantics. Unsupported proof features must not be silently ignored.

## 2. Independent policy axes

Do not confuse the selection scope, the required properties, the enforcement policy and evidence strength.

- Scope: expression/assertion, callable, actor handler, type invariant, module, package, or project. Selection may be configured externally with stable compiler-resolved identities; no new source keywords required for the first release.
- Properties: arithmetic/bounds/conversions first, then explicit contracts, effects, resources, ownership-linked facts, protocol/liveness and termination as separately admitted.
- Policy: checked (default; optionally prove and optimize), report (audit, no new proof-based rejection), require (specified obligations must be proved), certify (require authenticated evidence plus any separately specified independent proof checking). No blanket theorem of correctness is implied.
- Evidence: distinguish proven, disproven (counterexample), unknown, timeout, unsupported, not attempted, and assumed. Distinguish unreachable/vacuous obligations from nonvacuous proofs, and mathematical proof from backend refinement and executed conformance.

Package defaults may be tightened at narrower scopes. A weaker local policy cannot silently waive a required release/profile guarantee. Explicit exceptions must be visible in policy and evidence; they never weaken baseline safety. A project can gradually ratchet selected scopes/properties, not only increase a global percentage.

Illustrative configuration (not a final manifest schema):
```toml
[verification]
default = "checked"

[[verification.rules]]
scope = "payments::calculate_total"
policy = "require"
properties = ["arithmetic", "bounds"]

[[verification.rules]]
scope = "protocol"
policy = "report"
```

An ordinary function may contain no verification annotations at all. Existing proof-capable frontends should establish cheap obligations from typed CFG/SSA and inferred facts before using a solver. A timeout or unknown is never a proof. In checked/report code preserve existing checked behavior, including caught failures; in require/certify, unresolved required obligations reject admission with a diagnostic. Missing analysis is not proof coverage.

## 3. Mixed-mode interoperability

Verification policies are not different language editions or different calling conventions. A checked caller may call a verified callee and vice versa. A checked caller entering a callee whose proof relies on a precondition must establish it statically or enforce it at the boundary under the eventual contract semantics; otherwise reject the boundary. A verified caller must not assume an unchecked callee's advertised postcondition/effect/resource property without an admissible proof or an adequate checked boundary. For FFI, reflection, dynamic dispatch and imported artifacts use conservative summaries, explicit trusted assumptions or verified wrappers. Unknown transitive effects invalidate a corresponding required proof, not an unrelated ordinary checked call. Runtime validation may establish a fact for the normal continuation only, not absence of the boundary failure itself. Contracts must not be silently discarded at linking, optimization or hot reload.

Example (existing syntax, no new annotations needed):
```atto
pub fnc divide(int a, int b): int {
    return a / b;
}
```
Checked mode retains zero divisor and signed-min / -1 overflow behavior. A require rule demanding total arithmetic safety rejects this unconstrained function, but a function with sufficient guards can be admitted after proof. Deliberately handled arithmetic failure is legal ordinary behavior; a proof of correct handling is distinct from a proof that failure cannot occur.

## 4. Implementation and evidence

Reuse [research tracker #271](https://github.com/atto-lang/atto-spec/issues/271), existing refinement descriptors, [shared checked arithmetic proof contract #148](https://github.com/atto-lang/atto-common-source/pull/148), [LLVM source-derived division obligations #955](https://github.com/atto-lang/atto-source.llvm/pull/955), [pinned solver replay #263](https://github.com/atto-lang/atto-platform-conformance/pull/263) and [authenticated assurance ledger #169](https://github.com/atto-lang/atto-platform-conformance/issues/169). These are coordination anchors, not assertions of merge or implementation status. Audit their exact implementations before extending; do not fork a competing proof IR or approval ledger.

Rust-first shared proof services (possibly a future atto-verify.rs repository) should consume versioned typed facts, preserve finite-width and exceptional semantics, and emit stable obligation IDs, source spans, assumptions, result, counterexample if valid, solver/tool identity and dependency fingerprints. Reuse incremental declaration identities and semantic index facts; cache keys must include target semantics, trusted interfaces, compiler/solver identities, verification policy, and relevant typed IR/assumptions. Stale, partial or contradictory evidence cannot promote proof or artifact status. Explicitly identify unsupported portions and the trusted computing base. AttoIndex should expose proof queries; AttoCoverage reports proof coverage separately from execution coverage; AttoDebugger consumes counterexamples; AttoProfiler reports compile-time solver cost and measured runtime check-elision impact.

A receipt is not itself an independently checkable proof. Source-level proof does not establish backend lowering correctness. For removed checks, tie the proven condition and exact operands to the emitted operation, validate transformations, and compare optimized/unoptimized guest effects. A proof that never executes a function because of inconsistent assumptions must be diagnosed; no arbitrary assumptions to make strict mode green.

## 5. First acceptance vectors (target only)

| ID | Scenario | Required result |
|---|---|---|
| GV-01 | Existing unannotated program | ordinary checked compilation unchanged |
| GV-02 | Dynamic overflow, zero divisor, signed-min/-1 | preserve checked guest throws and handling |
| GV-03 | Proven bounded arithmetic/index | same result, no observable extra failure; check elimination only with sound proof |
| GV-04 | Required unconstrained division | counterexample or unresolved diagnostic; no strict artifact |
| GV-05 | SMT timeout/unknown | checked fallback; required property rejects |
| GV-06 | One selected callable in large unchecked package | verify selected obligations; unrelated code remains checked |
| GV-07 | Checked caller violates verified callee precondition | appropriate checked boundary or admission rejection, never assume |
| GV-08 | Verified caller relies on unproved callee guarantee | unresolved obligation, checked boundary or rejection; no false proof |
| GV-09 | Import/FFI/dynamic dispatch unknown effects | conservative summary; require rejects dependent guarantee |
| GV-10 | Changed callee contract or target width | dependent cached proofs invalidated |
| GV-11 | Contradictory assumptions / vacuity | diagnosed; no misleading proof coverage |
| GV-12 | Local override tries to relax required package guarantee | reject or explicit authorized policy exception; no silent waiver |
| GV-13 | Optimization with effectful operands and intermediate overflow | left-to-right once-only effects and intermediate failures preserved |
| GV-14 | Missing proof feature on backend | explicit unsupported/not attempted; required profile rejects |
| GV-15 | Zero-step CI / receipt without actual execution | NOT_EXECUTED; no parity claim |
| GV-16 | Solver-free AOT artifact and mixed-policy linking | no runtime solver or mandatory GC; actual target-specific guest evidence |

First deliver a small typed arithmetic/bounds slice on existing reference proof producers, negative controls, checked fallback and selection; then add portable fixture IDs and exact-tree executed receipts across applicable compilers. Contract syntax/refinements and advanced actor/resource proofs follow after existing work is reconciled. AttoLang 1.0 should provide useful gradual verification infrastructure, not require every application to be fully verified. Release qualification of the compiler/runtime remains separate from a user's choice of verification policy.

Research inspiration: [Pia](https://pia-lang.dev/) (automatic proof obligations, interval analysis, SMT, counterexamples and proof-driven check elimination). AttoLang retains its own checked semantics and incremental adoption policy.

## 6. Consolidation of overlapping gradual-verification proposals

This is the proposed integration target for [#424](https://github.com/atto-lang/atto-spec/pull/424), whose detailed safety obligations and 36 target vectors are incorporated here. Preserve the four independent axes above. The earlier checked/auto/audit/strict terminology is reconciled as follows: **checked** has an optional bounded automatic proof-search setting (auto is not a separate enforcement level); **report** means audit; **require** means strict; **certify** is a stronger evidence profile, not merely a synonym for require. CLI and attribute spellings remain unratified. Report requests never downgrade an inherited requirement. Checked compilation must remain possible without an SMT installation.

Generate obligations from typed HIR/MIR before check elimination: operation/type semantics, stable source span/identity, exact SSA operands, control-flow point and path constraints, memory/alias versions, assumptions and dependency digests. Verify all reachable incoming edges. Use exact mathematical integers or equivalent bitvectors with explicit width predicates. Model satisfiability is a candidate counterexample, not a replayed source witness. An UNSAT result under contradictory assumptions needs separate reachability/vacuity treatment. Unknown, timeout, error, unsupported and not attempted never authorize erasure. Mutation, aliasing, unknown calls, suspension and actor-turn boundaries invalidate dependent facts unless stability is established. Keep original evaluation, cleanup and error order; prove each intermediate result independently. In particular signed MIN remainder -1 is zero, while MIN division -1 overflows under the governing numeric contract.

Future contracts must use pure total specification expressions, with unbounded mathematical integers distinct from runtime bigint. Runtime precondition checks establish facts only on their successful continuation; non-executable predicates require proof or boundary rejection. Checked callers, FFI, dispatch and hot reload must not bypass relied-upon preconditions. No arbitrary assume escape hatch in v1. Solver deployment is build-time only. Report attempted/proved/erased separately, and bind cached evidence to exact IR, assumptions, semantics, compiler/checker identities and relevant dependency/interface digests. Keep analysis budgets bounded. A receipt is not a certificate, and a model-safe result is not an authenticated compiler proof.

The [consolidated 59-case target registry](../conformance/gradual-verification-v1.json) extends the original 16 acceptance categories and the 36-case draft in #424. It covers numeric errors, mutation/suspension, scope and boundary decisions, certification, cache staleness, effect preservation and solver failures. All cases remain NOT_EXECUTED. The shared interval reference [common-source #193](https://github.com/atto-lang/atto-common-source/pull/193) is a model-only implementation; no direct production check-elision authority follows from it.


## 6. Overlap disposition with specification PR #424 (review pending)

[PR #424](https://github.com/atto-lang/atto-spec/pull/424) independently covers gradual verification and has a 36-vector machine-readable target registry. Do not merge two competing normative policy vocabularies. Prefer #424's checked/auto/audit/strict surface proposal for review, with this document supplying orthogonal selection, property sets, and evidence requirements. Map this document's checked (optional analysis) to checked/auto, report to audit, require to strict for the selected properties; certify is an independent evidence requirement, not a weaker alternative policy or a v1 CLI promise. Audit/report is an output dimension and cannot weaken strict enforcement. Keep certification beyond the first implementation. Neither proposal ratifies a CLI or grammar. The pre-existing Rust compiler --verify=strict is a restricted quantity profile, not this general policy; preserve its behavior until a separately reviewed versioned migration. Reconcile the 16 cases here with #424's 36 vectors before normative merge; do not create a parallel registry. Proposed canonical direction is #424 for surface semantics and registry, with unique property-selection, explicit evidence and vacuity requirements from #425 incorporated during review.

For typed scalar facts use the existing Rust compiler scalar CFG exporter (`--index-cfg-v1`) and AttoIndex SSA verification work [#59](https://github.com/atto-lang/atto-index.rs/pull/59), [#64](https://github.com/atto-lang/atto-index.rs/pull/64), and structural identity [#52](https://github.com/atto-lang/atto-index.rs/pull/52). Structural validity is not authenticated source linkage. Start with immutable signed-i64 values, exact branch edges and literal guards; no memory-dependent facts, joins, loops, opaque call guarantees or check elision until their independent validation. Do not infer proof facts from lexical binding names, text conditions, or unversioned mutable slots.

## 7. Reconciled scope and policy follow-up

The consolidated policy vocabulary in this proposal and its existing registry is retained: optional automatic proof search is part of checked, audit maps to report, strict maps to require, and certify additionally demands admissible evidence. Historical surface labels are proposals only. Preserve the 40 existing target rows verbatim; add GV041–GV059 using these policy names. Resolve explicit selectors to unique compiler identities; ambiguous or duplicate scope/property rules reject rather than silently disappearing. Reporting never weakens an enclosing requirement. Unselected siblings retain their default policy. Do not change the existing restricted Rust quantity profile.

## 8. Relational proof candidates

Interval facts alone cannot establish the common case of two variable operands with a known ordering. The reference model in common-source #193 now supports bounded immutable scalar SSA order relations, including strict transitivity and exact comparison polarity. For an array access require nonnegative index and strict ordering against the same collection-length SSA value at the access. Preserve checks for nonstrict endpoints, stale length identity, or missing incoming-edge proof. A strict cycle indicates contradictory assumptions; do not credit a proof or remove code without separate reachability validation. Relational facts must be discarded or conservatively joined at control-flow merges and invalidated when the underlying memory/alias identity changes. The six additional target vectors (GV046–GV051) extend the consolidated registry; all remain NOT_EXECUTED. Actual compiler and optimization evidence remain separate.

## 9. Counted loop induction pilot

The source-free [loop induction model](../conformance/gradual-verification-loop-induction.smt2) covers a signed-i64 counter beginning at zero, nonnegative stable length n, invariant 0 <= i <= n, strict guard i < n and checked increment by one. Every admitted compiler proof must establish initiation, preservation on every actual reachable backedge, body safety at the exact use, and any facts used after loop exit. Termination is a separate opt-in property: the rank n-i decreases on the modeled transition, but this does not prove termination of arbitrary loop bodies, calls, or actor waits. Widening and iteration budgets must be conservative; a failed or unattempted proof never allows elision. Do not assume invariant truth, effect-free bodies, or stable length/alias identity without evidence.

Local source-free mathematical checks: libz3 4.13.3.0 via a minimal C API adapter, exact committed model Git blob fb8bdd7492c00a5b257ca4ea47cd90b564c24d51, SHA-256 20437e2e44019bb4c161770088afa72f87d46d22280eefc7f51b813a641f909a. P01–P06 UNSAT; M01–M06 SAT. No compiler lowering, independent certificate checking, hosted solver replay or guest execution is claimed. Target registry GV052–GV059 is NOT_EXECUTED. Keep the ordinary checked fallback, including exceptional behavior and existing runtime checks.
