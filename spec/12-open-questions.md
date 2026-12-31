# 12 — Open Questions and Compatibility Decisions

**Status: DRAFT; decisions here are not automatically accepted language rules.**

This ledger keeps conflicting historic contracts visible until backed by reviewed grammar, static semantics and actual cross-backend tests.

| ID | Question | Proposed resolution / next proof |
| --- | --- | --- |
| S-01 | Function forms | **Decided 2026-11-03:** `: T` and `-> T` are both valid, and `::` is optional. `::` is optional before both brace and `end` bodies. Open: confirm the [proposed parsing and formatter rules](16-lexical-and-grammar-reference.md#function-forms), then publish a versioned grammar corpus for all five backends |
| S-02 | Implicit immutable class fields versus older explicit `val` binding grammar | Specify class-field grammar separately from local declaration grammar; compile mutation negatives |
| S-03 | Match exclusivity/exhaustiveness versus ordered first-match arms | Define semantics of `match`, `match first`, `switch`, `over` and typed arm return; prove duplicate/overlap diagnostics |
| S-04 | Whether `trap expr` returns `Option<T>` or `Result<T,E>` | **Resolved 2026-11-17:** `Result<T, Error>`, never wrapping a `Result` twice (`Result<T, E \| Error>`); see [chapter 07](07-errors-and-failure.md#trap) |
| S-05 | `throw` without a catch: raise, supervisor notification or an ordinary terminal throw? | Define exact effect escalation and non-actor root exit; execute unwind/supervision fixtures |
| S-06 | Actor `state {}`, `handle_state(critical-read/write ...)` and `using state...` equivalent spellings | **Decided 2026-12-22:** `handle_state` is the canonical spelling; `state {}` is declaration form only; direct sealed-state access is a compile error. See [decisions/2026-12-22-actor-hop-fences.md](../decisions/2026-12-22-actor-hop-fences.md) |
| S-07 | Actor send result/admission type, `ready`, `done`/`get_done()` and output streams | Lock typed API and admission linearization before declaring transport parity |
| S-08 | Concurrent-default actor scheduling and MaxActorThreads MEDIUM/HIGH | Default concurrency and `serial` opt-in are decided in [chapter 22](22-concurrency-and-shared-ownership.md); capacity, fairness and continuation admission still require proof and runtime lease tests |
| S-09 | Exact initial runtime thread count on JVM/LLVM/.NET | Distinguish explicit bootstrap workers from host-created threads; measure each runtime and define profile-based budgets |
| S-10 | Canonical project root/manifest (`.ores.pkg.toml`) and `ORES_PATHS` migration | Reconcile with `.oreslangc.cfg.toml` / `ORESLANG_PATH`; symlink and dual-extension fail-closed suite |
| S-11 | `define macro` expansion, hygiene, compile-time API, import and capabilities | Static expansion IR with exact source maps; no runtime host reflection dependency |
| S-12 | `#symbol` cross-isolate interning and match equality | Pin identity and serialization rules for std/core versus userland; exact wire tests |
| S-13 | Which borrowing operations may span `await` or `select`? | **Decided 2026-12-22:** suspension is a loan fence; only proven read-only loans may cross. See [decisions/2026-12-22-suspension.md](../decisions/2026-12-22-suspension.md) |
| S-14 | `.atto` support on all five backends and `.ores` deprecation horizon | Publish executable positive and negative migration fixtures per immutable head |
| S-15 | Full guest AOT and compiler-generated reflection metadata | **Decided 2026-12-22:** full-AOT, zero guest GC is a language invariant for all implementations; strict builds fail before output, never fall back. See [decisions/2026-12-22-aot-zero-gc-invariant.md](../decisions/2026-12-22-aot-zero-gc-invariant.md) |
| S-16 | GPU blocks, layouts, actor locality and hard-RT profiles | Qualify platform capabilities/latency; prohibit metadata-only claims |
| S-17 | Synchronous convenience API suffix rules vs async-only I/O | **Decided 2026-12-22:** all I/O is async; no `_blocking` helpers are admitted. See [decisions/2026-12-22-suspension.md](../decisions/2026-12-22-suspension.md) |
| S-18 | Source permission flags and manifest schema parity | Version the flags-2-env mapping, manifest, enforcement and deny tests across all CLIs |
| S-19 | Hierarchical `define supervisor`: typed spawn intrinsics, async hooks, policy configuration and root failure disposition | Fix exact signatures, static strategy declaration, cancellation/await semantics and runtime-owned generation-fenced CONTROL; execute nested supervision source on all backends; see [chapter 13](13-supervisor-hierarchies.md) |
| S-20 | `Actor.pipe(...)` versus `Actor.connect(...)`: constructor descriptor grammar, graph admission `Result`, typed endpoint handles and connection capabilities | Proposed initial API uses contextual unspawned actor constructors for `pipe` and live `ActorRef` operands for `connect`; reconcile syntax/variadics and test atomic publication on five backends; see [chapter 14](14-actor-pipeline-factories.md) |
| S-21 | Recursive `Actor.pipe` builder composition, deferred `.start()` ABI and explicit nested supervisor scopes | Draft reconciliation changes the initial immediate-return factory proposal to an unstarted, move-only descriptor; require review of compatibility, async start result, reverse DATA replies, bounded quotas and exact-head guest test parity; see [chapter 15](15-nested-actor-pipelines.md) |
| S-22 | Full Unicode identifier profile and normalization | Basic Greek alphabet and Han-script letter support are the required minimum (chapter 16); the wider Unicode profile, Unicode version, normalization and confusable policy remain open. Prove Greek and Han name binding and guest execution on every backend. |
| S-23 | `String` versus `string`, and template literal interpolation | Java accepts both type spellings. Choose one canonical spelling and specify templates; see [chapter 17](17-primitives-and-core-types.md) |
| S-24 | Integer overflow details | **Decided 2026-12-22:** checked per type; overflow/division-by-zero are ordinary guest errors, never wrapping. See [decisions/2026-12-22-arithmetic.md](../decisions/2026-12-22-arithmetic.md) and [chapter 17](17-primitives-and-core-types.md) |
| S-25 | Whether `int / int` gives `float` or an integer | **Decided 2026-12-22:** `int / int` truncates toward zero and returns an `int`. See [decisions/2026-12-22-arithmetic.md](../decisions/2026-12-22-arithmetic.md) |
| S-26 | Mutable borrow spelling: `rt borrow mut`, `rt mut borrow` or `&mut` | Chapter 04, the Java diagnostic and the v0.6 grammar each differ. Pick one and update all three |
| S-27 | Stored state for heap-backed actors | Fixed-size state is simple to commit, while arena memory can be half-written at a crash. Choose persistent structures, a per-turn scratch arena or another design, and check it against the zero-GC goal; see [chapter 18](18-runtime-guarantees.md) |
| S-28 | What a reference from `spawn` means across a restart | **Decided 2026-11-05:** it addresses the actor instance and survives restarts, and it fails as `TERMINATED` once the instance has ended; see [chapter 18](18-runtime-guarantees.md) |
| S-29 | Per-actor stack quota and proper tail calls | Chapter 18 requires both. Open: how a quota is enforced without a probe on every call, and whether to admit the Wasm tail-call proposal or have the compiler turn tail calls into loops |
| S-30 | Typed local const and explicit initialization | Proposed target: [chapter 27](27-implicit-const-and-const-mut.md) and [chapter 28](28-explicit-initialization-no-implicit-defaults.md); actual backend admission remains unverified. |
| S-41 | Lowercase "must" in v0.1 prose versus BCP 14 capitals | **TARGET** — Editorial pass converting every lowercase requirement to MUST/SHOULD; until then lowercase "must" in rule sentences is normative ([chapter 00](00-scope-and-status.md)) |
| S-42 | Which line breaks end a statement | **UNRESOLVED** — Examples omit every semicolon, while chapter 16 records that compilers need them except before `}`, `fi` and `end`. Pick one testable rule covering lines that start with `\|>`, `.`, `-`, `+`, `(` and `[`; publish a lexer/formatter corpus with negatives |
| S-43 | Reserved words as member names (`Actor.pipe` while chapter 01 calls `pipe` a keyword) | **TARGET** — permitted only directly after `.`; never as free identifiers or declaration names |
| S-44 | `if e as const name` uses `const` for a runtime binding, unlike statement `const` | **PROPOSED** — Documented contextual meaning (immutable runtime binding); decide whether to respell as `as val` with a formatter migration |
| S-45 | Four meanings of `?` (optional type, omittable parameter, propagation, ternary) | **TARGET** — Disambiguation in chapter 01, parenthesized ternary inside argument lists; decide whether to keep the ternary |
| S-46 | Typed local annotation order: `let Task<int> work` (chapter 06) versus `val box: Box<...>` (chapter 02, and what compilers accept today) | **UNRESOLVED** — Pick one canonical order for locals. Parameters are decided: both `Type name` and `name: Type` are accepted (chapter 01) |
| S-47 | Implicit constructors (`Point(...)`, `Increment(1)`) versus "constructors use an explicit `constructor(...)`" | **UNRESOLVED** — Decide whether classes/records get a field-order constructor; until then reject calls that match no declared constructor |
| S-48 | Shadowing of `val`/`let`/`const` in inner scopes | **UNRESOLVED** — Same-scope redeclaration is an error; decide inner-scope shadowing with move/borrow interaction tests |
| S-49 | Symbol literals containing spaces (`#with spaces` was lexically unterminated) | **PROPOSED** — Unquoted symbols are identifier-shaped; settle the delimited form `#"with spaces"` (also recorded in chapter 16) and its interning identity |
| S-50 | Value-parameter default syntax and the `_` / `omit` call-site markers | **UNRESOLVED** — No chapter defines them; specify grammar, evaluation timing (declaration versus call site) and effect rules for default expressions |
| S-51 | Failure disposition of detached `do nb { }` Tasks | **TARGET** — In [chapter 06](06-async-and-scheduling.md): parent scope waits; unhandled failure becomes parent-scope failure; execute race fixtures |
| S-52 | `recover` for `raise`: syntax, scope, effect typing and interaction with `defer` | **UNRESOLVED** — Undefined; compilers reject `recover` until a contract exists |
| S-53 | Unqualified import found in both a project root and an environmental root | **TARGET** — In [chapter 09](09-modules-and-aot.md): ambiguous unless pinned by the manifest; same-tier collisions are already diagnosed |
| S-54 | Infix `spawn A() pipe spawn B()`: staged-descriptor versus immediate-spawn interpretation | **UNRESOLVED** — Preserve existing chapter 14–15 deferred `Actor.pipe(...).start()` semantics; reject ambiguous infix forms pending separate ratification and executed compiler fixtures |
| S-55 | Dropping an unstopped `ActorGraph` | **PROPOSED** — drop requests graceful stop and the owning scope awaits completion; must-use diagnostic for a discarded admission `Result` |
| S-56 | Equality operators `==` versus `eq` | **UNRESOLVED** — Chapter 16 records `eq` as canonical and `==` as an alias; confirm, and define numeric (`1` versus `1.0`) behaviour |
| S-57 | Synchronous calls to actor methods through an `ActorRef` | **DECIDED** 2026-12-22: rejected; only `send`/request messages cross the actor boundary. See [decisions/2026-12-22-actor-hop-fences.md](../decisions/2026-12-22-actor-hop-fences.md). Reviewed-by: https://github.com/atto-lang/atto-spec/pull/957 |
| S-64 | Default namespace imports, the `default` manifest entry and re-exports | **TARGET** — In [default namespace imports and re-exports v1](../language/default-namespace-and-reexports-v1.md): owner-directed syntax; execute multi-package guests before claiming support. Re-exports from other packages, namespace re-exports and `export pub *` stay out of v1 |
| S-65 | `${NAME}` expansion in import strings | **UNRESOLVED** — Static imports v2 says import strings have no interpolation; two compilers expand `${NAME}`. Decide with [atto-spec#956](https://github.com/atto-lang/atto-spec/pull/956) whether to remove it or keep a legacy mode |
| S-66 | Speculative isolation between tenants in one process when tenant actors run in parallel | **PROPOSED** — In the [AttoAssembly tenant profile](../proposals/attoassembly-tenant-profile-v1.md): mask every guest access. Branch-target isolation and sharing a physical core need measurement before a mechanism is chosen |
| S-69 | Extension methods on types the author does not own | **PROPOSED** — [Extension methods v1](../proposals/extension-methods-v1.md): static functions with method-call syntax, imported by name; no attachment, shadowing, conformance or actor receivers. Owner decisions 2026-12-25: a collision with an accessible member is a compile error, and the spelling is `pub extension mtd (T self)`. The remaining rules await review. |

**Observed on 2026-11-03** ([chapter 19](19-observed-status-2026-11-03.md)): for S-01, both Java and LLVM accept only `: T { }` and `-> T { }` on free functions. For S-14, the Java launcher refuses `.atto` files.

## Changes requiring special scrutiny

Any change that impacts message admission, transport encoding, exception precedence, actor-state authority, task cancellation, memory dropping, package boundary resolution or reflection must include a security review and a source-level conformance update. A document is not enough to attest protection against hostile guest programs.

## Suggested review order

First settle lexical syntax, bindings and core type checking; then ownership/actors and errors; then async/channel lifetimes and isolation; then backend ABI/full AOT; finally optional optimization profiles. Keep individual feature decisions small enough for reproducible fixtures and isolated pull requests.

## Existing cross-references

- [Java language design](https://github.com/ores-truffle-oreslang/oreslang-source.java/blob/main/docs/LANGUAGE.md)
- [Java sealed actor state contract](https://github.com/ores-truffle-oreslang/oreslang-source.java/blob/main/docs/ACTOR_FAMILIES_SEALED_STATE_V1.md)
- [LLVM exception semantics](https://github.com/ores-truffle-oreslang/oreslang-source.llvm/blob/main/docs/EXCEPTION_SUPERVISION_SEMANTICS.md)
- [LLVM Atto module import migration](https://github.com/ores-truffle-oreslang/oreslang-source.llvm/blob/main/docs/ATTO_MODULE_IMPORT_MIGRATION.md)
- [Conformance Task blocks](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/blob/main/docs/TASK_BLOCKS_V0.md)
