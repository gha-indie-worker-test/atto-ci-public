# CBC checked withdrawal vertical slice (draft addendum)
Coordinates [CBC RFC #631](https://github.com/atto-lang/atto-spec/pull/631) and [conformance #1826](https://github.com/atto-lang/atto-platform-conformance/pull/1826). No grammar ratification or guest support implied.

## Reconcile prior contracts
[Design by contract #211](https://github.com/atto-lang/atto-spec/pull/211) proposes `requires expr;` and `ensures |r| -> expr;`, with callee-side checked entry and normal-return checks. Preserve that candidate instead of introducing an incompatible contract spelling. Java #792 proposes pure `where it...` predicates and explicit checked construction; its parser/rule substrate is not evidence of guest support. The CBC umbrella examples are conceptual only. No `old(...)` in this slice: #211 explicitly defers bounded borrow-safe snapshots. Do not independently ratify a scalar spelling or binder where existing grammar work is unresolved.

## Mathematical obligation (not a source grammar)
Let M = 2^63 - 1; Money(x) iff 0 <= x <= M; Pre(b,a) iff Money(b) and Money(a) and a <= b. The result r = b - a must satisfy Money(r) and r + a = b. Arithmetic in the verification condition is mathematical integer arithmetic; machine lowering requires a separate no-overflow/translation obligation. Nonvacuity requires a satisfiable Pre. Missing precondition, negative amount, add-instead-of-subtract and constant-zero mutations must be distinguished from correct behavior. Solver UNKNOWN is never PROVEN.

## Profiles
1. Candidate checked runtime scalar contracts: preserve #211 behavior. The pinned guests use comparison-only predicates because Rust #516 explicitly rejects checked arithmetic inside predicates. Their postcondition r >= 0 is weaker than exact subtraction; a return-42 observation is a test, not a proof of the stronger contract. Requires/ensures failures must not be treated as interchangeable parser errors.
2. Proposed strict static profile: must discharge caller, body, postcondition, overflow and lowering obligations with unchanged specifications; reject unknown without guest emission. Static profile is separate, not a silent weakening of #211 release guards. Runtime-only and proof-elided paths must preserve observable semantics, including evaluation and cleanup.
3. Independent refinement-type admission and boundary checking: reuse explicit checked construction and purity rules after spec reconciliation; no representation or ABI promise here.

Reference evidence: conformance SMT model evaluated by Z3 4.13.3 (expected sat,unsat,sat,sat,sat,sat,unsat); independent bounded signed i8 enumeration 65,536 input pairs plus i64 edges and three mutations. Solver verdicts are not independently checked proof certificates. No backend compiler/guest evidence. Next: establish shared typed VC schema, prove lowering preserves checked semantics, and qualify exact-head guest receipts.
