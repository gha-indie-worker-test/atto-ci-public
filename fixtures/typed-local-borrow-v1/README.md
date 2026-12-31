# Typed local shared loan v1

Target contract: atto-lang/atto-spec#743. The ordinary type annotation names the referent; `borrow!` initializes a lexical shared loan. These fixtures are candidate cross-backend requirements, NOT_EXECUTED until a backend records exact source/compiler identity, actual guest result or semantic ownership/type rejection (no artifact). A parse error, unsupported syntax, or host-only model is not a semantic rejection pass. The legacy fixture is for the versioned compatibility profile. No mutable/rebindable inference is claimed.

| Fixture | Expected |
| --- | --- |
| pass/canonical.atto | Guest exit 42 |
| pass/legacy.atto | Same guest exit 42 |
| fail/owned-return.atto | Reject owned escape |
| fail/wrong-referent.atto | Reject nominal mismatch |
| fail/shared-write.atto | Reject mutation through shared loan |

## Reference-model checks (not guest qualification)

Run `node formal/typed-local-loan-cleanup-bounded-v1.js` from the repository root. The finite reachable-state model uses three receipt slots, two lexical scopes, a two-reader counter ceiling and two issuance generations per slot. It checks exact receipt admission, scope-local release on continue/break/return/exception/cancellation, owner move exclusion, generation exhaustion and reader-count correspondence. The executed model explores 306 states and 7,956 transitions (3,879 accepted, 4,077 denied), with zero oracle violations; each of five deliberately weakened rules is detected. This is an abstract shared-loan model; it does not establish compiler control-flow cleanup insertion, nested reborrow semantics, arbitrary generation widths, concurrent linearizability, or guest execution. The existing SMT-LIB invariant is a separate abstract model.

Run `node formal/projected-reborrow-bounded-v1.js` for the separate projected-loan proposal. The bounded domain has two disjoint abstract fields, three ordered lexical loan slots and read/exclusive rights. Pairwise conflict checks distinguish ancestors from incomparable loans; children must remain within parent authority, and an ancestor cannot be released while a child is live. The proposed access rule blocks overlapping ancestor writes under descendant loans and ancestor reads under exclusive descendants. It is not a ratified mutable-local syntax rule. The executed model reaches 273 states and checks 15,561 transitions (2,125 admitted, 13,436 denied) with zero oracle mismatches and five detected mutants. This complements the existing field footprint and sibling mask models, rather than replacing them. No dynamic index alias, arbitrary-depth proof, suspension or concurrent execution is covered.

The source-local `typed-local-loan-reference-v1.yml` workflow checks both bounded-model censuses and the eight expected SMT outcomes on the exact same-repository PR head. This gate is MODEL_ONLY; a green result never promotes any compiler or guest fixture from NOT_EXECUTED. Hosted execution is pending until a real runner completes the steps.

## Exact public runner receipts (2026-12-13)

- [Reference-only runner](https://github.com/zed-pkg-test/rust-app/actions/runs/49181309638/job/151294612668): conformance head `fabb235fdef2629463993d3cf316a3f4838c28a5`, tree `d97b79db512151e56e5d417ed1d348c203fa0833`; exact model blobs and unchanged tree verified. Both finite models passed (23,517 transitions, ten mutant classes); Z3 4.8.12 produced five UNSAT and three SAT results for the reader invariant.
- [Java JVM witness](https://github.com/zed-pkg-test/rust-app/actions/runs/49181436929/job/151295022106): same conformance head/tree; public Java main `cc4e94f5c1a7a79d11857343f32224f539a4f576`, tree `0b0dc1420fb3040459c8f979cc00f377bfbc4d52`; separate test adapter, GraalVM 25. Five JUnit tests executed, no skips/errors/failures. Both canonical and legacy source files ran through LinkedProgramRunner and returned 42 with empty stdout. All three negatives parsed successfully and failed in OresCompiler.parseAndTypeCheck: borrowed return versus owned nominal type, immutable shared-field mutation (E_MUTABILITY), and LoanItem versus OtherItem initializer mismatch. This is real JVM guest execution for positives and semantic check-only evidence for negatives (not a separate artifact-emission test). No Native Image, other backend, or current moving-head claim; the original fixture bytes were unchanged.

## Compositional scope-cut proof

`formal/typed-local-loan-scope-cut-v1.smt2` models arbitrary nonnegative integer scope depths and an authenticated live receipt at a lexical depth. Splitting a scope exit at an intermediate depth gives the same release set as a direct exit, with exactly-once release for exited scopes and preservation of surviving outer scopes. Five UNSAT obligations and three SAT mutant controls were locally replayed via the Z3 C API; the committed Git blob `2d288c01a60eef84ce37e019b106b531a6d4b785` matches the locally executed file. This proof is pointwise and does not establish emitted CFG edges, dynamic scope identity, parent-child ordering, actual cleanup actions or concurrent retirement. The source-local CI gate now includes this separate model, pending hosted replay on the expanded head.
