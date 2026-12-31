# Implicit read-only local object binding v1

**Status: owner-directed target profile (2026-12-13); not global compiler admission.** The conformance corpus is [atto-platform-conformance#2017](https://github.com/atto-lang/atto-platform-conformance/pull/2017). Reconcile with [local bindings v2](../spec/27-implicit-const-and-const-mut.md), [explicit ownership operations](../spec/04-ownership-and-memory.md), [implicit argument borrowing](implicit-argument-borrow-v1.md), and typed-local explicit loan work. Do not reinterpret legacy source silently.

~~~atto
const int v = 5;
const int y = v; // Copy scalar; both remain valid.
~~~

~~~atto
const LocalLoanItem v = new LocalLoanItem();
const LocalLoanItem y = v; // readonly loan, not a second owner
const z = y;                // readonly reborrow, same original allocation
~~~

## Admission and typed ownership

1. A freshly constructed ordinary class starts with exactly one owner. Fixed readonly local binding of an already live named ordinary class owner yields a scoped read loan; a named live read loan yields a reborrow. Intrinsic Copy scalars remain by-value. Exact typed and inferred readonly local declarations are equivalent. The nominal annotation names the referent, not the owning authority; a checker must retain an effective borrowed type and provenance in HIR/MIR and all downstream stages.
2. For the initial fixed `const` profile require resolved exact referent type, tracked source and compatible local scope/domain. Do not silently infer copies, ownership transfers, implicit shared ownership, temporary lifetime extension, mutable implicit loans, arbitrary projected aliases, or cross-actor publication. Unsupported types, generic or erased cases and unresolved lifetimes reject before emission. Broader binding forms require separate qualification.
3. `borrow! v` is the explicit read-loan control. The type annotation cannot strip the loan. A new `const mut` binding from a bare class reference must not manufacture writable ownership; explicit exclusive loan or transfer is subject to its own existing rules. `take! v` and its exact `move!` alias consume a live owner, not a loan. `copy!`, `copy!!`, and `share!` remain distinct.
4. Each child loan has the same ultimate allocation identity and domain as its parent and cannot outlive the parent or original owner. A live child prevents invalidating its ancestor authority. Multiple readonly loans may coexist; conflicting writes, move, destruction, rebind, and owner escape must reject until affected loans end. Lexical release is sufficient for this initial profile. Earlier last-use release is an optimization only with all-path proof, not a required interpretation of ambiguous scopes.
5. No owned return, actor send, closure/task capture, or suspension can acquire/extend ownership through an implicit loan. Existing explicit lifetime and continuation proofs govern any subsequently admitted escape or suspension. Never promote a successful return type conversion, host reference representation or GC retention to ownership authority.
6. Compile initializer exactly once before publishing the new binding; lexical shadowing uses the previous binding identity. Keep cleanup, scope exit, exceptional/cancellation and actor-domain checks on the effective loan representation. Physical pointer/handle copy or omission is permitted only when observable ownership and lifetime semantics are preserved. No additional allocation or mandatory reference counting is introduced by syntax.

## Formal reference obligations

[implicit-local-loan-induction-v1.smt2](../formal/implicit-local-loan-induction-v1.smt2) models owner-count/loan-count preservation for arbitrary nonnegative integer counts under one abstract transition; induction applies to any finite sequence of those admitted transitions. A separate strict rank and end-bound edge lemma composes along finite reborrow chains. Four UNSAT counterexample queries and three SAT defective-rule controls were executed via the local Z3 C API, in order `unsat sat unsat unsat unsat sat sat`. The SMT model abstracts identities, physical cleanup, control flow, mutable loan conflicts, concurrent transitions, scope authentication, and runtime ABI; those are not proven by this file. The bounded reference model in #2017 additionally checks 684 transitions and detects eight defective rules.

## Migration and actual Java baseline

Do not enable the new profile across legacy backends without source and test migration. At pinned Java main `d1cc5ea36a956ba7bc8225d79618ec2568ef0541`, tree `23023b5370cae6e46d9c61241d951a3572943fa6`, the [actual JVM/checker witness](https://github.com/zed-pkg-test/rust-app/actions/runs/49204589590/job/151369793516) executed all 19 cases: six passed, 13 failed, zero skipped. Both scalar guests, explicit owner transfer, and writable-owner controls ran; legacy bare class assignment consumed the owner, explicit typed borrow mismatched the nominal annotation, and two scope fixtures encountered unrelated arrow-assignment parser restrictions. Neither an unrelated failure nor a generic readonly owner diagnostic certifies a tracked loan. All eight backends require independent exact-tree real guest evidence; no backend parity or Native Image claim is made.
