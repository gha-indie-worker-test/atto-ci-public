# Explicit suspension colors and effect-polymorphic composition v1

**Status: DRAFT, owner review required. No grammar ratification, compiler support, formal proof or guest execution is claimed.** This is an additive proposal, not permission to remove function coloring. The owner explicitly rejects colorless functions, methods and routines. Existing [suspension spelling](../language/susp-effect-shorthand-v1.md), [generic callables](../language/generic-callables-v1.md), [unified effects](../language/unified-inferred-effects-v1.md), [effects and lifetimes](../spec/23-effects-and-lifetimes.md), [typed tasks](../language/typed-task-payload-sync-v1.md) and [TaskFuture control](../language/task-future-control-v1.md) remain authoritative.

## 1. Problem and non-goals

Two different problems are often conflated: callers of a potentially suspending operation must explicitly admit that effect (necessary coloring), and library authors duplicate entire algorithms solely to accept callbacks of different colors (avoidable duplication). Separately, a join of computations driven by one task may not offer independent scheduling. Solve the latter two, not the first. A synchronous computation that now needs asynchronous data necessarily changes its contract; no effect variable may disguise that change.

* Every concrete fnc, routine, method/mtd (including bare, static, out-of-line and virtual methods), lambda, generator and callable type has a statically known suspension color. Unmarked means no explicit guest suspension. Do not infer a new source color from a body or caller.
* Preserve explicit await and other existing admitted suspension syntax. No implicit await, blocking bridge, implicit spawn, automatic Future wrapping/flattening, or colorless callable type. A direct-style suspending function returns its declared result, not automatically a Future.
* Preserve the separate canonical distinction between guest-language suspension and transparent runtime parking/cooperation. This proposal does not introduce new transparent I/O, new parking privileges, actor reentrancy or a change to scheduler policy.

## 2. Candidate nosusp modifier (phase A)

Owner direction (2026-12-11): accept `nos` as the short spelling of `nosusp`. Proposed default canonical formatter spelling is `nos`, symmetrical with `susp`; retain `nosusp` as an equivalent long-form alias. Both denote exactly the same negative guest-suspension color, alongside canonical `susp` and aliases `suspends`, `⧖`, `∂`. Unmarked, `nos` and `nosusp` have equal static guest-suspension effect identity; nosusp records explicit API intent, not a new overload or ABI. Preserve explicit negative-color intent: normalize `nosusp` to `nos` by default (optional long-form style may emit `nosusp`); never strip either to an unmarked declaration. Normalize existing positive aliases per current formatter policy. Never silently recolor unmarked code. Duplicate/conflicting modifiers, including `nos nos`, `nos nosusp`, `nosusp nos`, `nosusp nosusp`, and either negative alias combined with any positive alias (e.g. `nos susp`, `nos ∂`), reject before lowering. Apply to all existing callable positions (named, member, lambda, generator and callable type), subject to their independent grammar and effect constraints; do not invent positions.

Illustrative candidate (not parser evidence):
```atto
pub nos fnc inc(int x): int { return x + 1; }
pub nosusp fnc inc_long(int x): int { return x + 1; }
pub susp fnc ready(): int { return await 42; }
pub fnc bad(): int { return await 42; } // reject even if always ready
```
An explicit await (including pipeline await and dead branches) must retain lexical admission checks. No effect elimination before checking. A nosusp function is not necessarily pure, bounded, nonblocking at the host level, allocation-free, or a no-yield critical callback. The existing runtime-cooperation distinction is essential: prove no forbidden parking/yield/migration separately in critical and real-time contexts. No change to existing pure restrictions, fail-closed unknown summaries or actor mode defaults.

## 3. Candidate explicit suspension-effect polymorphism (phase B)

A two-element lattice N <= S describes the guest-language suspension ceiling; each instantiation is N or S, never colorless. An explicitly declared generic suspension binder denotes a finite family of colored callables, not a third runtime color. Infer *arguments to an explicitly declared binder* from authenticated callback types; do not infer whether an ordinary declaration has a binder. Require explicit binder declaration, declared bound and a mechanically visible conditional call form. Reserve no grammar in this PR.

Semantic pseudocode (NOT Atto grammar):
```text
family map<E in {N,S}, T,U> : (List<T>, Callable<E,T,U>) -> List<U> @ E
  each element, in source order:
    if_static E == N: output.append(invoke callback(element))
    if_static E == S: output.append(await invoke callback(element))
```
First pilot may use ordinary explicitly colored wrapper declarations over a checked compile-time template, rather than introducing a new effect syntax. A later owner decision can choose between a dedicated effect binder, reuse of existing generic/effect-row syntax, or checked generation of two concrete declarations. Each expansion is independently checked with canonical syntax and ownership rules. No unconditional await in a generic N instance; no await elision as an admission shortcut. Compile-time branch checking validates every permitted specialization (including unused exported instances) or narrows the declared domain; runtime branches do not refine the static effect. Source-level generic conditional invocation must be explicit about possible suspension; no runtime reflection or dynamic color test.

At a concrete call site ordinary invocation requires N and canonical explicit suspension admission applies for S. A callback family with effects E1 and E2 may declare ceiling E1 join E2. Always-suspending operations force S; a family advertised as exactly E cannot unconditionally suspend independently of its arguments. For recursion/SCCs compute a finite fixed point over bounds and validate both specializations. The full inferred semantic effect row (including block, parking, cleanup, failure, allocation and authority-related operations) is separate from this lexical color bit. Preserve latent effects for callbacks, streams, task and future values and charge them at actual execution boundaries, without making construction an implicit call.

Default exact effect identity for callable type equality and overload resolution. Candidate safe widening N -> S is an explicit checked adapter in the first pilot, only with compatible parameter/result types, ownership, capture, failure, other effects, receiver and ABI. Adapter preserves single invocation, source ordering, identity/provenance where required and no artificial yield; cannot spawn or mint capabilities. No implicit narrowing S -> N, even when the body or observed invocation is immediately ready. Keep existing arity/nominal overload restrictions; no new effect-only overloading. An interface whose contract is N cannot accept an S implementation; an S interface caller continues to see S even if its implementation is N. Hot loading cannot widen an admitted effect or invalidate a live continuation; exported AOT signatures, generic keys, dictionaries/vtables, inline caches and artifact hashes bind resolved effect summaries. Unknown dynamic/FFI/extern calls fail closed; no runtime effect erasure.

For higher-order pipelines, sequential map/filter/fold/and_then preserve source order, exactly-once callback evaluation and error semantics. No implicit parallel map from N, no purity inference from color, and no general algebraic handler that discharges suspension. Multiple effects may be joined as upper bounds, never as permission grants. Borrow checking remains on typed CFG/MIR after expansion and specialization, including closure capture, prior argument loans, defer/drop/finally, cancellation and exceptional edges. Protected state loans never cross a forbidden suspension/yield; a suspendable callback is not automatically Send/Sync or transferable across tenants.

## 4. Structured joining (phase C, separate from polymorphism)

Start from the existing typed task contract; no new syntax required to illustrate explicit concurrent work:
```atto
pub susp fnc main(): int {
    val TaskFuture<int> a = task<int> { return 20; };
    val TaskFuture<int> b = task<int> { return 22; };
    val int x = await a;
    val int y = await b;
    return x + y;
}
```
Both children are independently admitted before the first wait. This is not a guarantee of parallelism or of scheduler fairness beyond the advertised profile. An ordinary susp call stays in the current logical task; sync task remains inline on the same thread and TaskId under existing proof conditions. Do not let a multi-join silently spawn functions or turn an independently admitted child into inline polling. A function returning a Future is not necessarily susp; scope-exit retirement, blocking admission, cleanup and ownership must still be checked. Do not promise nosusp task creation where scope retirement can require explicit guest suspension.

Candidate typed library operations, names provisional: join_all for already admitted affine receipts, and try_join_all for fail-fast cancellation of owned children plus drain. No universal cancellation authority on unrelated Future<T>. Preserve one-level result unwrapping; joining Future<Future<T>> must not flatten. No cloning or repeat observation of affine payloads; get_ready() transfers the sole receipt while retaining task control, as already specified. Result availability, cancellation request, terminal commitment, and physical retirement are distinct. A join waits for results according to its policy; scope-exit reclamation still waits for physical quiescence. A proposed completion observer must not be conflated with get_ready() or actor get_done() or grant new control rights.

Before publishing a multi-join, verify receipt ownership, same-scope/tenant authority where required and no duplicates/forged handles; on failure release staged borrows/registrations without consuming an unrelated receipt. Once admitted, join owns the consumed receipts; no second await. Observe all inputs (not merely await them serially for fail-fast), with bounded waiter registrations and generation-fenced wakeups. Result tuple order follows argument order, not completion order. For join_all collect typed outcomes only under a separately approved failure representation; for try_join_all preserve canonical throw/raise/panic/cancellation distinctions and existing supervisor policy, request cancellation only for owned controllable siblings, retire/drain before releasing borrowed storage, and clean up unreturned affine payloads once. A winner/first-failure tie-break rule and cancellation-vs-commit arbitration must be specified; do not promise deterministic race winners absent deterministic scheduling. Do not mask panic or intercept supervisor CONTROL. Unsupported profiles reject before emitting an artifact. Bounded nonparking registration, self-join/cyclic-dependency detection where provable, starvation safepoints and FFI blocking isolation are independent obligations; cannot guarantee application deadlock freedom.

## 5. Research comparison (primary sources, checked 2026-12-11)

* Rust [Keyword Generics Initiative](https://blog.rust-lang.org/inside-rust/2022/07/27/keyword-generics/) and [archived async evaluation](https://rust-lang.github.io/effects-initiative/archive/evaluation/effects-in-rust/async.html): research direction for abstracting over modifiers while keeping sync/async contexts. Not a claim async keyword generics shipped. Atto differs: direct result type, explicit task creation, AOT ownership and actor contracts.
* Flix [effect polymorphism](https://doc.flix.dev/effect-polymorphism.html) and [effect system](https://doc.flix.dev/effect-system.html): higher-order effects depend on callbacks. Borrow the explicit abstraction and bound checking, not wholesale inferred coloring/purity reflection or its exact subtyping.
* Koka [row polymorphic effect types](https://arxiv.org/abs/1406.2061): formal effect-row inference and composition. Borrow mathematical effect accounting; do not import implicit suspension or general multi-shot handlers across affine resources.
* Effekt [contextual effect polymorphism](https://effekt-lang.org/docs/concepts/effect-polymorphism): illustrates ergonomic higher-order reuse, but Atto rejects hiding suspension in contextually effect-agnostic concrete callables. Keep explicit binder and call boundary.
* Swift [SE-0296](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0296-async-await.md) (async/await implemented; reasync discussed), [SE-0421](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0421-generalize-async-sequence.md) (throws/isolation polymorphism implemented), and [SE-0533 review](https://forums.swift.org/t/se-0533-generating-synchronous-overloads-of-async-functions-with-a-macro/87019) (macro approach considered, not assumed shipped): different sync/async ABI entries make one implementation body different from one machine entry. Generate checked specializations, not unchecked keyword stripping.
* Kotlin [composing suspending functions](https://kotlinlang.org/docs/composing-suspending-functions.html) and [CoroutineScope](https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines/-coroutine-scope/): distinguish direct suspend functions from explicitly started children and scope lifetimes. Retain Atto's explicit await boundaries, affine receipts and actor isolation.
* Tokio [join!](https://docs.rs/tokio/latest/tokio/macro.join.html): concurrent branches on one task are not independently scheduled or parallel. A blocked branch can prevent the others progressing; Atto multi-join must not erase task identity.
* Austral [linear types](https://austral-lang.org/tutorial/linear-types): resource linearity motivates preserving affine receipts, not importing its full execution model.
* Motivation: [Ryan Winchester's 2023 post](https://x.com/ryanwinchester/status/1702730128520830994) and [What Color Is Your Function?](https://journal.stuffwithstuff.com/2015/02/01/what-color-is-your-function/). Coloring is intentional in Atto; reuse across colored specializations is the goal.

## 6. Compiler architecture and proof obligations

Use existing typed call graph / SCC analysis to validate declared effects, not rewrite them. HIR carries color, binder/bound, exact callable signature and source suspension markers; MIR carries resolved color, loan/failure/cleanup edges, explicit suspend and task operations. Specialization caches include effect substitution; generate direct native calls for N, continuation-aware lowering for S; immediate-ready S paths may avoid continuation allocation and scheduler handoff but do not erase static S. No implicit host blocking, guest JIT or interpreter fallback for full AOT. Bound specialization count, recursion, frame memory and task admission. No universal ABI change or unproved frame coallocation.

Proof plan (not completed):
1. Lean or equivalent: syntax-directed typing/effect admission and substitution lemma, N cannot reach explicit guest suspension, widening soundness under full type/effect/ownership compatibility, specialization preservation, affine result linearity. Model runtime safepoints separately; never claim N means no descheduling.
2. TLA+/TLC or finite-state checker: completion before/during registration, duplicate wakeup, cancellation vs commitment, failure during admission, physical retirement fence, multi-join on one carrier, parent cancellation and bounded queue saturation. Safety without fairness; progress conditional on fair scheduling and terminating/cooperative external operations. No claim of general deadlock freedom.
3. Native bounded model checking and ASan/TSan/UBSan: lifetime/cleanup, ABA/generation fencing, one live continuation and wake ticket, retained frames until quiescence. Model proof is not implementation proof; require refinement/trace comparison.
4. Shared guest conformance for Java/JVM and Graal AOT, LLVM, Forge, .NET Native AOT, Wasm, JS, Rust native/Wasm, Cranelift, HDL and realtime/embedded applicable profiles. Preserve existing unsupported behavior, exact source/compiler/tree/target/toolchain/binary receipts, positioned semantic negatives with no artifact, real stepful tests; no host-only/parse-only certification.

## 7. Decision gates

A: ratify the owner-selected `nos`/`nosusp` alias pair, positions and proposed formatter default, precise distinction from parking, migration/collision analysis. B: choose binder and explicit conditional invocation grammar after checked dual-specialization prototype; no third color. C: choose join API, failure result type, tie policy, scope/control constraints and retirement protocol. D: formal model plus executable backend proofs before feature promotion. The companion target registry is review material only. Legacy spec snapshots are not new normative destinations. Do not change compiler or formatter grammar until owner approval; keep this draft held for explicit review.

### Negative marker lexical and tooling checks

`nos` and `nosusp` are exact whole-token contextual callable modifiers; do not split identifiers such as `nose`, `nostalgia` or `nosuspicious`, or rewrite strings/comments. Apply identical admission and typed effect identity across every already-supported callable modifier position, including `nos fnc`, `nos routine`, `nos mtd`, `nos method`, static/out-of-line and bare methods where admitted, callable types and lambdas. No new callable positions are authorized. The formatter must reject invalid mixed/duplicate markers rather than deduplicating; preserve the explicit negative intent and never rewrite `nos` into an uncolored callable. Audit existing identifier collisions before grammar admission. No backend support is claimed.
