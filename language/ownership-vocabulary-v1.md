# AttoLang ownership vocabulary v1

**Status: TARGET specification; browser subset and Rust model only.** Syntax
admission is not proof of complete native guest runtime implementation.

**Canonical spelling:** New code and formatters prefer `borrow!`, `borrow! mut`, `take!`, `share!`, `copy!` and separately gated `copy!!`. `move!` is the owner-approved synonym for `take!` (see the [copy contract](copyable-ownership-v1.md)); normalize both expression spellings to one transfer event. `share!!` has no established semantics in this vocabulary: reject it as unsupported, never split it into `share!` and logical negation or guess a deep-sharing/mutable-sharing meaning pending an explicit language decision. Reject `rt take` in expressions and formal parameters. Legacy `rt borrow`, `rt share`, `rt copy` are migration compatibility aliases with identical typed events, ownership proof and lowering; they never bypass borrow checking. `rt ref`, `rt deref`, `rt unref` remain checked-handle operations, not automatically `ref!`, `deref!`, `unref!` aliases. The bare words are not newly reserved. The separate [Pointer<T> v1 profile](pointer-aot-safety-v1.md) defines the explicit borrowed-local exception: `ref!`, `deref!` and `unref!` alias the corresponding rt forms only when proven Pointer<T> authority is present. Other checked-handle families are not automatically admitted.

| Spelling | Meaning | Proof obligation |
| --- | --- | --- |
| borrow! value | Explicit scoped shared read loan | No overlapping mutable loan |
| borrow! mut value | Explicit exclusive mutable loan | One writer, no shared readers |
| take! value / move! value | Transfer unique ownership | Old owner invalidated; no loans; preserve identity |
| share! value | Shared ownership of transitively frozen data or an explicitly guarded synchronization container | Unique writable capability consumed; no direct shared mutation |
| copy! value | Shallow/value-copy operation | Copy or equivalent proven type trait |
| copy!! value | Deep clone into separate object graph | Fresh nested allocations; preserve cycles/internal alias topology |
| mut / mut! | Mutable binding/referent qualifier | Same context, proof and lowering; must not bypass exclusive borrows |
| lt! a | Named lifetime binder | Name is a plain identifier, not a runtime value |
| lifetime! a | Long-form lifetime binder alias | Canonical formatter spelling lt! a |
| Borrow<T, lt=a> | Reference with named lifetime | Owner outlives named region |
| freeze! take! value | Consuming deep-immutability conversion | No surviving mutable alias or interior mutability |
| weak! shared | Non-owning reference | Atomic upgrade gives Option<Shared<T>>; generation and domain check |
| pin! take! value | Fix pointee storage address | No relocation; not OS-thread pinning |
| drop! value | Consume owner/release resource | No double-drop, live borrow, or unverified destructor |

## Explicit mutable qualifier alias (owner direction 2026-12-14)

`mut!` is a contextual spelling alias of `mut`, not a new ownership operation. Accept either wherever the corresponding `mut` qualifier is already admitted (binding/referent qualifier, receiver/formal, closure parameter or argument), including `borrow! mut! x` wherever `borrow! mut x` is legal. Normalize at the grammar/typed-mode boundary to the existing mutable qualifier; no new IR event, ABI, allocation, permission, overload identity, refcount or runtime dispatch. Preserve the distinction between binding reassignability and mutable referent authority in each context. The canonical ownership and borrowing checks are unchanged; a readonly signature or frozen/shared referent cannot gain write rights from either spelling.

`mut!` requires an attached single bang and at least one ASCII whitespace character immediately after it, matching the existing bang operator rule. `mut ! x`, `mut!x`, `mut!! x`, duplicate qualifiers (`mut mut! x`, `mut! mut x`) and `mut!` with no required operand/declaration are not alternate spellings; do not tokenize a separated `!` as the alias or consume a valid logical NOT elsewhere. Ordinary identifier use of `mut` remains contextual. Formatter may preserve either spelling, or normalize to `mut` with checked round-trip equivalence; never remove an unrelated logical NOT. Both `f(mut! x)` and `f.call mut! x` (under the explicit bare invocation profile) use the same checked call plan as `f(mut x)`. Unsupported contexts remain unsupported, not silently widened by the alias.

## Deep copy versus shallow copy

copy!! must not use the shallow clone of the root pointer. For an object
graph, use a bounded source-to-destination identity table. Repeated references
and cycles in the source graph map to the SAME cloned destination node, but
they must not point back into the source graph's mutable storage.

Validate the graph, type provenance and domain before admitting clone. An
unknown foreign pointer, external mutable alias, interior-mutability escape,
unsupported dynamic type or unbounded allocation fails closed. Failed clone
must roll back all partial allocations and leave the original owner usable.
For primitive immutable values, copy!! can be an independent value copy.

## Typed local loan bindings (target)

An explicit shared loan initializer determines the ownership qualifier of a
fixed local `val` binding. The ordinary type annotation names the referent;
it does not promote the loan to an owned value. For example:

~~~atto
val TestCase test_case = borrow! suite.tests[case_index];
~~~

This has the same typed loan, lexical root, lifetime and read-only authority as
`val borrow TestCase test_case = rt borrow suite.tests[case_index];` in the
legacy migration vocabulary. The initializer is evaluated once. The declared
referent must still be checked against the projected type; an unrelated nominal
annotation is not a cast. The owner remains live, and no copy, move, allocation
or reference-count increment is implied merely by this spelling.

The local cannot be consumed as an owner, returned as an owned result, mutated
through a shared loan, retained beyond the owner's lifetime, or carried across
an unproved suspension. Release the loan on all applicable scope exits,
including continue, break, return, exception and cancellation. Existing
last-use shortening remains subject to the same verified lifetime rules.

This rule does not change the meaning of a fresh owned initializer such as
`val TestCase test_case = new TestCase(...)`. It is distinct from default
argument borrowing. Backend qualification must demonstrate the exact typed
local form, explicit legacy spelling, nested/indexed projection, referent
mismatch rejection, mutation/owned escape rejection and actual guest execution.
Do not infer mutable or rebindable loan semantics from this narrow shared
`val` slice. Unsupported implementations must report that limitation.

The [implicit local loan v1 profile](implicit-local-borrow-v1.md) separately covers bare named class initializers for fixed readonly const locals. Do not reinterpret explicit projected val loans as implicit borrowing or general mutable admission. Historical JVM evidence for this narrow explicit profile: [five actual tests](https://github.com/zed-pkg-test/rust-app/actions/runs/49181436929/job/151295022106) on Java cc4e94f5c1a7a79d11857343f32224f539a4f576 and corpus fabb235fdef2629463993d3cf316a3f4838c28a5, both exact trees checked, two guests returned 42 and three semantic type/ownership checks rejected. That historical receipt does not certify the moving Java head, native AOT or the separate implicit profile.

## Lifetimes and implicit borrowing

Named binders use lt! a, NEVER Rust-style apostrophes. They can appear in
generic signatures and are referred to using named lifetime arguments:

~~~atto
// TARGET grammar: not yet executable in the browser compiler.
fnc read_first<lt! a, T>(Borrow<T, lt=a> value) -> T
~~~

For nonprimitive callable arguments, an unadorned parameter implicitly borrows
at the call site. In the strict target `T x` equals `borrow! T x`, and `mut T x` equals `borrow! mut T x`; writes through a readonly formal are rejected even if the caller supplies `mut`. Infer transitive effects to validate, not upgrade, declared authority. Historical inferred-writer profiles are migration-only. No explicit Borrow<T> or borrow! token is needed in the
ordinary case. Explicit borrow! is still useful for disambiguation; mut requests
an exclusive mutable loan. The compiler must prove the owner outlives each
loan, track escaped closures/returns, and fence cancellation and suspension.

A pinned owner may move its *handle* within an allocation domain that
preserves the pointee address. However, task capture, actor mailbox admission,
guarded-region promotion, and frozen-region publication can relocate storage
into another allocator or actor arena. They MUST fail closed unless the
backend provides a typed, independently authenticated stable-address handoff
proof. The restricted canonical verifier rejects these with
`E_PIN_BOUNDARY_TRANSFER`. Copying to independently allocated storage does not
inherit the original pin, and the original pinned allocation stays pinned.

Pinning alone cannot make a live borrow safe across await or actor retirement:
continuation ownership and deterministic cleanup need separate proofs.

## Resource release and shared ownership

drop! is a consuming *statement*, not a function returning an owned value.
The old owner becomes unusable immediately, and active loans prohibit release.
A resource-owning value must run an authenticated destructor and reclaim its
allocation exactly once, including on checked exceptional/cancellation paths.
Until those runtime paths exist, a backend must reject resource-owning drop!
rather than implement a successful no-op. Scalar drop! can invalidate a local
without any heap destructor.

share! and freeze! are distinct operations with complementary effects: share!
must prove transitively frozen ordinary reachable data before publication,
consume any original unique writable capability, and retain the same allocation
on shared-to-shared duplication. freeze! can produce a frozen unique owner
without creating shared ownership. Neither operation can upgrade a temporary
read-only loan into shared ownership or bypass actor/tenant admission. Writes
through shared handles are forbidden except through explicit, independently
verified synchronization guards (such as trusted RwLock<T>) protecting interior
mutable storage. A frozen owner still needs domain-specific Share/Send/Sync
proof and tenant admission.

## Call-site ownership decision table (target semantics)

The **default for a nonprimitive class argument** is a scoped, readonly
`borrow!` loan. The caller writes `inspect(owner)`, not
`inspect(borrow! owner)`; both mean the same read loan when the callee
declares `fnc inspect(Packet p)`. This is not an implicit clone, move, share,
or pin, and it does not extend the owner's lifetime. A compiler may retain an
explicit *versioned migration profile* until that behavior is verified across
methods and backends.

| Intent | Canonical spelling | Admission condition |
| --- | --- | --- |
| Ordinary readonly call | `inspect(owner)` | Implicit `borrow!` for a named live nonprimitive owner, valid for the call only |
| Disambiguated readonly loan | `inspect(borrow! owner)` | Identical rights and lifetime to the implicit loan, never an escape hatch |
| Exclusive mutable call | `update(mut owner)` | Unique write authority, no overlapping shared or mutable loans; `borrow! mut owner` is an equivalent explicit spelling |
| Consuming call | `consume(take! owner)` / `consume(move! owner)` | Formal explicitly declares `take! T`; old owner is invalid and no live loan survives |
| Frozen sharing | `share! frozen_owner` | Transitive readonly proof or an explicitly verified synchronization guard; no implied mutable sharing |
| Shallow copy | `copy! owner` | Independent root with no unproved mutable child alias; otherwise reject |
| Deep graph copy | `copy!! owner` | Independent mutable reachable graph with cycle/identity preservation and rollback on failure |
| Pinned storage | `pin! take! owner` | Consuming pin of stable pointee storage; a cross-domain handoff needs a separate backend proof |
| Explicit release | `drop! owner;` | Standalone consuming statement; no live loans, double release, or missing destructor path |
| Immutable conversion | `freeze! take! owner` | Consuming deep freeze; no surviving writable aliases |
| Non-owning weak handle | `weak! shared_owner` | Proven shared source, region/generation authentication on later upgrade |

The presence of `borrow!` in user source must **not** authorize a borrow of
an unowned temporary, an expired or moved value, a borrowed value returned as
owned, or a live loan across `await`, actor admission, or cancellation without
independent lifetime proof. `pin!` proves a storage-address property, not
those missing borrow or actor-domain rights. Conversely, an implicit borrow
must never silently stand in for `take!`, `share!`, `copy!`, `copy!!`,
`pin!`, or `drop!` when the operation changes ownership or storage.

**Executable evidence boundary:** this table is a language contract, not a
claim that every spelling works in every compiler profile. In particular,
the initial Rust compiler profile covers top-level synchronous class calls;
method/constructor/actor and async boundaries require separate admission
and exact-head guest tests. Until then, unsupported cases fail closed.

## Backend status and conformance gate

The Rust browser compiler (atto-source.rs PR #344) accepts primitive ownership
operations, including contiguous copy!! and scalar drop!; object-graph cloning,
resource destruction, weak/pin lowering and named lifetime generics still
reject until verified guest execution exists.

The canonical borrow checker (atto-borrow-checker.rs PR #43) models ownership
events for move, shallow/deep copy, borrow, freeze, shared publication, weak
probes, pin and drop; its host-only implementation supplies bounded cyclic
graph clone, immutable graph freeze, Arc/Weak upgrades, Pin<Box<T>> storage,
and a conservative lt! lifetime constraint checker.

Java, LLVM, .NET, Forge and Wasm backend implementations are NOT VERIFIED.
A passing host model or documentation test cannot establish native guest
behavior. Require exact-head source-to-typed-IR-to-machine/Wasm differential
tests, actor and tenant isolation, cancellation cleanup, sanitizer/equivalent
evidence, and honest unsupported gates.

See the [current AttoLang language specification](https://github.com/atto-lang/atto-spec), [shared ownership and explicit guards](shared-ownership-and-guards-v1.md), and [platform conformance PR #76](https://github.com/atto-lang/atto-platform-conformance/pull/76).

## Minimum negative regressions

1. Copy versus deep copy with non-Copy objects, repeated child aliases and cycles
2. Deep-copy independence under subsequent source and clone mutation
3. Use-after-take, use-after-drop, double-drop and release while borrowed
4. Graph freeze from live alias, unsafe exterior pointer or mutable cell
5. Weak upgrade after retirement, wrong-region permit or recycled generation
6. Pin relocation prohibition, with handle moves and cross-thread transfers
7. lt! lifetime shadowing, dangling outlives, unknown binder, and unsafe escape
8. Borrow conflict among implicit/shared/mut accesses across repeated CFG arms
9. Parse copy!! as adjacent bangs, not copy! plus unary boolean not; reject unratified share!! as a unit; prove move!/take! equivalent, including use-after-transfer and live-loan denial
10. No success-shaped backend output for unimplemented heap/actor operations

These regressions are required even if native CI minutes are unavailable;
NOT EXECUTED is never equivalent to PASSED.


Bang-suffixed keyword operators require at least one ASCII whitespace character immediately after the complete suffix (`!` or `!!`). No whitespace or comment is allowed between the keyword and its suffix. A comment alone does not satisfy the following whitespace requirement. Formatters emit one separating space. This does not change `!=`, `!eq`, or ordinary logical NOT. Reject a missing separator rather than interpreting Rust-style keyword invocations.
