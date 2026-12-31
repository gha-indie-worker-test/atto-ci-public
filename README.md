> **AI agent instructions (organization-wide):** Before working on code, issues, or pull requests, read and follow the [organization `AGENTS.md`](https://github.com/atto-lang/.github/blob/main/AGENTS.md), including its **merge-first stealth-development policy**. Honor any repository-local `AGENTS.md`, explicit holds, and GitHub-enforced rules.

# atto-spec

Canonical AttoLang language specification, including syntax, semantics, types, ownership, and concurrency.

## Canonical naming and documentation migration

[AttoLang](https://github.com/atto-lang) is the sole canonical project name; configure repository remotes as `https://github.com/atto-lang/atto-spec.git` and refer to `.atto` in new examples. [atto-spec](https://github.com/atto-lang/atto-spec) owns normative grammar, ownership, lifetime, effects and actor contracts; [atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance) tracks executed verification. Distinguish design proposals from tested compiler support and do not advertise zero-step CI as guest conformance.

## Atto Theater application-platform architecture

The adopted platform names are **Atto Theater** (OTP-style application platform), **Atto Director** (supervision), **Atto Ensemble** (actor groups, typed topics and subscriptions), and **Atto Runtime** (execution engine). These are architectural names, not new language keywords or claims of completed guest support.

- [Atto Theater v1 — canonical naming, layering, safety boundaries and conformance plan](architecture/atto-theater-v1.md)
- [Polyglot actor guest contract v1](architecture/polyglot-actor-guest-contract-v1.md): language-neutral Actor API/ABI/runtime boundary, artifact admission, lifecycle, frames, capabilities, suspension, hibernation, ownership, restart/upgrade, binding profiles and conformance gates; DESIGN TARGET / NOT EXECUTED.
- [Distributed Theater ingress, routing and admission v1](architecture/distributed-theatre-routing-admission-v1.md): owner-directed target; [42 conformance obligations](conformance/distributed-theatre-routing-admission-v1.json), host-only bounded model, no guest execution.
- [Event-sourced actors v1 — append-only domain events, deterministic replay, commit/ACK semantics and conformance targets](architecture/event-sourced-actors-v1.md): **draft proposal**; explicitly distinct from durable snapshots/changefeeds and not a claim of implementation or backend support.

- [First-class actor hot upgrades and deployment API v1](architecture/actor-deployment-api-v1.md): draft management interface, per-actor provenance, transactional upgrades, canary and rollback semantics; bounded operation model, no guest certification.
- [Distributed architecture declarations, Architecture IR, graph verification, protocol compatibility and SMT rollout models](architecture/distributed-architecture-declarations-v1.md): `define architecture` / `define arch`, `define deployment`, `define topic`, plus folded `atto-arch` candidates ([IR v1](architecture/architecture-ir-v1.md), [identity envelope v1](architecture/architecture-envelope-v1.md), [graph projection reconciliation](architecture/architecture-ir-reconciliation-v1.md), [unified envelope v2 candidate](architecture/architecture-envelope-v2-candidate.md)), folded `atto-arch-verifier` certificates ([graph verifier v1](architecture/architecture-graph-verifier-v1.md), [closed-cut certificates](architecture/architecture-closed-cut-certificates-v1.md), [bound path evidence](architecture/architecture-bound-path-evidence-v1.md)), folded `atto-protocol-registry` [directional record compatibility](architecture/protocol-directional-compatibility-v1.md), and folded `atto-formal-models` [deployment closure](architecture/architecture-deployment-closure-and-seams-v1.md), [bounded rollout search](architecture/architecture-bounded-rollout-search-v1.md) and 20 Z3 SMT-LIB2 models (`formal/architecture-models/`); proposal and host reference only, no compiler extraction certification.

## AttoLang 1.0 release acceptance

- [AttoIndex semantic indexing and local SQLite MCP](architecture/atto-index-release-v1.md): mandatory release gate for every Tier 1 compiler; implementation and executable evidence independently gated.

## Purpose

Define normative syntax and semantics; document actor isolation, effects, ownership, and portability requirements.

## Repository responsibilities

- Keep interfaces, schemas, and behavior documented in a backend-neutral form where applicable.
- Use test fixtures and reproducible evidence to distinguish proposed behavior from implemented behavior.
- Record breaking changes, migration notes, and dependencies on other AttoLang components.

## Initialization contracts

- [27 — Type-first implicit const and explicit const mut](spec/27-implicit-const-and-const-mut.md)
- [28 — Explicit initialization and no implicit default values](spec/28-explicit-initialization-no-implicit-defaults.md)

## Language contracts

- [Grouped `impl` methods for classes and structs](language/grouped-impl-receivers-v1.md) — proposed receiver syntax, unchanged nominal and structural checks. Guest execution unverified.

- [Stateful actors and elastic process memory v1](architecture/stateful-large-heaps-v1.md): owner-directed TARGET; preserves 4 GiB private actor heaps, enables large capability-checked external regions and 108 GiB aggregate guest-memory qualification; NOT_EXECUTED.
- [Actor language host and language-neutral API/ABI v1](language/actor-language-host-abi-v1.md) and [Actor extension negotiation and checkpoint interchange v1](language/actor-extension-negotiation-v1.md): candidate contracts for embedded language-host runtimes, synchronous 10-bit extension negotiation (`polyglot`, `proxy`, `hotload`, `durable`), upgrade admission, and foreign-language actors across [atto-actor-abi.c](https://github.com/atto-lang/atto-actor-abi.c), [atto-polyglot-actors](https://github.com/atto-lang/atto-polyglot-actors), and [atto-proxy-workers](https://github.com/atto-lang/atto-proxy-workers); no backend certification.

- [Unified annotations and attributes v1](language/unified-annotations-attributes-v1.md): owner-approved design direction; shared `@`, `#[...]`, `#![...]` semantics, typed retention, conditional compilation, build-only macros, proof and actor policy; [55 target scenarios](conformance/unified-annotations-attributes-v1.json), NOT_EXECUTED.

- [Stateful select arm policies and event combinations v1](language/select-arm-policies-v1.md): owner-directed TARGET for contextual ready/once/case/when, bounded rolling rate limits and atomic all/any/quorum; bounded host oracle only, guest/compiler parity NOT_EXECUTED.

- [First-class schemas, contracts, generation and declarative migration v1](language/schema-contracts-migrations-v1.md): owner-directed design target; `define schema`, `implements`, `extends`, `conforms`, TypeSpec/JSON Schema interoperability, `atto gen`, `atto migrate`; [38 target cases](conformance/schema-contracts-migrations-v1.json), NOT_EXECUTED.

- [Confidential computing v1](language/confidential-computing-v1.md): host-side TEE attestation and key-release target, independent of secure per-TenantVM shared-process isolation; hardware support **NOT VERIFIED**.

- [Unit, contextual tuples and record literals v3](language/unit-tuple-record-v3.md): owner-directed literal grammar amendment and [158 target vectors](conformance/unit-tuple-record-v3.json); explicit brace-bar Records and patterns, dot-prefix aggregate aliases, anonymous empty Map default, explicit Unit tuple slots, static quoted-equals labels; guest execution NOT_EXECUTED. [135 callable/Entry target vectors](conformance/dotted-callable-types-v1.json) include the return-first `Fnc<R, ParameterTuple>` constructor; anonymous positional tuples retain explicit delimiters unless context is definitive.

- [Pipeline-native control-flow subject patterns v1](language/pipeline-control-subject-patterns-v1.md): pipe-delimited unary subject binders, canonical switch case/default and match on, shared destructuring and once-only evaluation; guest execution not verified.

- [Temporary Java behavioral reference and AOT/zero-GC acceptance baseline](language/java-reference-baseline-v1.md): explicit profiles and evidence boundaries; language-owner decisions remain authoritative.

- [Alternative equality edition proposal](proposals/equality-value-vs-identity.md): exploration only; current eq/neq, legacy aliases and is identity remain authoritative.

- [Actor DATA codec selection](architecture/actor-data-codec-selection-v1.md) and [grammar-neutral policy](architecture/actor-data-codec-policy-v1.md): design target, existing wire compatibility and separately gated host reference subsets; no new ABI or compiler support.

- [Actor execution classes](language/actor-execution-classes-v1.md), [scheduler domains](language/actor-scheduler-domains-v1.md) and [scheduling policy](language/actor-scheduling-policy-v1.md): candidate carrier topology and affinity; physical serial ceiling independently gated.

- [Runtime control loop v1](language/runtime-control-loop-v1.md): **TARGET** (owner decisions D1–D7 accepted 2026-11-29) consolidated `run()`/`tick()` loop contract: phases, event routing (actor-to-supervisor traffic is CONTROL/DATA/WAKE, not NIO), per-domain keeper PARK with carrier-integrated timers and readiness, wake-ticket sources, single-threaded mode, and serial versus ordinary actor scheduling. The resolved conflicts are in [control-loop owner decisions v1](proposals/control-loop-owner-decisions-v1.md). No backend parity claimed.

- [Actor incarnation retirement v1](proposals/actor-incarnation-retirement-v1.md): proposed draft for reclaiming dead actors without tracing. A runtime reaper in the scheduler's CONTROL/RECLAMATION phases handles clean and unclean terminations through one path; supervisors only set policy; a per-incarnation resource ledger lives outside the actor heap; quiescence counters wake reclamation when they reach zero; supervisors are notified after cleanup or at its deadline (owner decisions of 2026-12-25). A [bounded host model](research/actor-retirement-model-v1.mjs) catches all 9 mutants and generates a [17-trace vector shared by every backend](conformance/actor-incarnation-retirement-v1.json); no backend has executed it.

- [Clocked hardware actors v1](proposals/clocked-hardware-actors-v1.md): proposed draft for compiling a small serial-actor subset to synchronous hardware: one clock and reset per module, declared mailbox capacity, one turn per edge, checked arithmetic, and failure with supervised restart. Bounded host model only; no compiler implements it.

- [Authenticated incremental build cache](proposals/incremental-compilation-unit-boundaries-v1.md): proposed unit identity and provenance, never an authorization to reuse an untrusted artifact.

- [Recursive layouts and typed identity graphs](language/recursive-layout-graph-wire-v1.md): target independent alias, layout and inhabitation proofs, candidate graph profile distinct from existing tree codecs. No wire or guest admission.

- [Unsafe lexical proof boundary](language/unsafe-blocks-v1.md): fail-closed target for independently authorized trusted host operations, not guest-native admission or a permission grant.

- [Runtime authentication gates v1](proposals/runtime-authentication-gates-v1.md): plan for a third, runtime gate behind the two existing unsafe admission gates — CFI-style indirect-target and continuation checks (after Microsoft's CFI) and PAC-style authenticate-at-use pointer/handle checks (after Apple's pointer authentication). Target design only; no grammar, no backend certification.

- [Continuation and runtime requirements register v1](proposals/continuation-runtime-requirements-v1.md): deduplicated CONT/FV/HUNGRY/ASYNC requirements register (98 rows: 53 P0 / 41 P1 / 4 P2) consolidating the goroutines-and-threads design thread and superseding the requirements content of merged docs #922/#923. Prices the no-Tokio maintenance commitment across the eleven conformance-matrix backends and allows JVM/.NET/JS backends to delegate to host-native continuations behind the conformance contract. Register only; no backend certification.

- [Hosted permission policy](language/host-permissions-v1.md): independent ceilings, explicit deny, runtime revocation and fail-closed native admission target.

- [Hosted asynchronous HTTP and filesystem](language/hosted-async-http-fs-v1.md): target APIs with typed errors, scoped host capabilities, lifetime and backpressure; host-only evidence is not linked guest support.

- [Hosted HTTP byte response and origin pool](language/hosted-http-byte-pool-v1.md): proposed bounded HTTP/1.1 byte stream and per-origin pool; open questions listed, no backend certification.

- [Deep-learning computation proposal](language/deep-learning-computation-v1.md): exploratory model declarations and shape-aware tensor/autodiff contracts, not global grammar ratification or backend support.

- [Implicit-parallel AOT admission and progress model v1](proposals/implicit-parallel-aot-safety-v1.md): host-only admission checker, static manifest and bounded progress explorer for the [Bend-inspired implicit-parallel RFC](research/bend-inspired-implicit-parallel-v1.md); 23 mutation controls and deterministic worker-count checks, with all compiler, scheduler and device execution **NOT_EXECUTED**.

- [Fatal-fault containment evidence](spec/28-fatal-fault-containment-evidence.md): independently scoped claims, physical retirement and safe isolated verification; no backend certification.


- [Browser compiler integration profile](spec/23-browser-compiler-profile.md): dated Wasm/ESM execution evidence, tenant-worker topology and explicitly unsupported target features.

- [Actor attached state and guarded activation](language/actor-attached-state-and-lifecycle-v1.md): nominal schema ownership, initialization fence and scoped state access target; no compiler certification.

- [Typed actor job envelopes and acknowledgements](language/actor-job-envelope-v1.md): candidate single-worker dispatch, admission versus settlement, bounded volatile and durable ledger distinctions; not an implemented guest ABI.

- [Typed constant imports and startup environment constants](language/constant-imports-v1.md): per-declaration once-only immutable values; current v2 selector rules remain authoritative.

- [Bounded reactive admission and lazy collections](spec/23-pull-push-and-lazy-collections.md): target demand, ownership, terminal race and physical accounting; host model only.

- [Inferred and explicit named lifetimes](spec/27-inferred-lifetimes.md): target provenance, lifetime elision and checked loan relations; checked-handle bang aliases remain an independent unratified proposal.

- [Typed task payloads and inline sync](language/typed-task-payload-sync-v1.md) and [TaskFuture control](language/task-future-control-v1.md): independently scheduled children, affine result receipts, same-thread inline scopes and cancellation/retirement targets; compiler evidence independently gated.

- [Conditional expression versus statement forms](spec/27-value-conditionals-and-do-if.md): strict target, preserving the separately gated arm-local v2 profile.

- [Checked directional I/O](language/io-direction-shorthand-v1.md), [prefix/postfix reads](language/postfix-channel-read-expression-v1.md), and [mixed endpoint pipes](language/mixed-endpoint-pipe-v1.md): single-operation and continuous graph contracts; host models only, not portable guest certification.
- [Pipeline failure accounting](language/pipeline-effect-proof-v1.md), [handler boundaries](language/pipeline-handler-boundaries-v1.md), and [declared actor ingress](language/declared-actor-pipe-signatures-v1.md): checked effects and lifecycle targets with independently gated compiler/runtime evidence.

- [Type tests, conversion and scoped using](language/type-tests-casts-and-using-v1.md): candidate explicit type predicates, branch-local capture and checked conversion; no universal execution claim.

- [Adversarial sequence conformance](language/seq-adversarial-conformance-v1.md) and [void return vectors](conformance/void-early-return-v1.json): target tests, not portable execution certification.

- [Field-sensitive borrowing and projected actor-state receivers v1](language/field-sensitive-borrow-effects-v1.md): target typed disjoint places/NLL, authenticated method effects, and projected receiver write ceilings; not guest-certified.

- [Caret return and scoped sequences](language/return-shorthand-and-sequences-v1.md): contextual return syntax and comma sequences; portable execution independently gated.
- [Opt-in v2 callable-body migration](language/callable-body-migration-v2.md): v1 remains the default; draft version selector and checked migration only.

- [Result/Option payload discard patterns v1](language/adt-payload-discard-patterns-v1.md): `Ok()` / `Err()` / `Some()` and `(_)` wildcard patterns discard payloads without inventing bindings, with guarded/exhaustive matching and AOT verification requirements. **Proposal only**; no universal backend parity claimed.

- [Typed match/switch arms v1](language/typed-match-switch-arms-v1.md): candidate `case Pattern : Type -> body` and `on Pattern : Type -> body` grammar, switch defaults, no implicit fallthrough, and async/error typing. **Proposal only**; guest implementation and parity are tracked separately.

- [Immutable `with` copy-and-update v1](language/with-copy-update-v1.md): candidate Record field addition/type change and nominal Struct same-type reconstruction with strict ownership gates. Guest and backend parity are not yet verified.

- [Inline collections and nominal Entry/Map mutation (candidate)](language/inline-collection-literals-v1.md): `key => value` Entry literal, `{key => value}` Map literal, checked mutable upserts, `get(): Option<V>`; target only, not guest-certified ([conformance #99](https://github.com/atto-lang/atto-platform-conformance/pull/99)).

- [Named parametric bundles and explicit inference v1](language/parametric-bundles-inference-v1.md): target bundle application, seeded refinement and literal specialization; not guest-verified.

- [Named-generic collection layouts](spec/27-collection-layout-named-generics.md): target layout and nominal struct field initialization; host reference only.

- [Telemetry source identity and tracing](spec/27-telemetry-source-identity-and-tracing.md): target contract; host reference checks do not establish guest execution.
- [Lazy runtime error references and source provenance v1](language/lazy-runtime-error-source-references-v1.md): defines three coexisting mechanisms — VCS-tracked, compile-time generated, and runtime/JIT-generated instrumentation — plus build-bound source maps, lazy Base62 error references, JVM/CLR/V8 capability boundaries, and a per-backend [conformance matrix](conformance/lazy-runtime-error-source-references-v1.json); TARGET, all backend rows NOT_EXECUTED.

- [Virtual actor identity and directory](spec/20-virtual-actors-directory-inspection.md): target contract; host reference checks do not establish guest execution.

- [Collection slicing, spread and Unicode](language/collection-slice-spread-v1.md): target contract; host reference checks do not establish guest execution.

- [Interface and trait receiver conformance](language/implements-receiver-conformance-v1.md): target contract; host reference checks do not establish guest execution.

- [Loops and iteration](spec/27-loops-and-iteration.md): target contract; host reference checks do not establish guest execution.

- [Checked i64 edition and migration](language/checked-i64-arithmetic-v1.md): target contract; host reference checks do not establish guest execution.

- [String scalar snapshots](language/string-scalar-snapshot-v1.md): proposed checked conversion between `String` and Unicode scalar values; no backend certification.
- [Owned array slot replacement](language/array-slot-replacement-v1.md): proposed `Array.set` ownership contract; negative indexes and the result type are open.

- [Numerical semantics v1](language/numeric-semantics-v1.md): exact integer, decimal, fixed-point, vector and dimension targets; source-free reference checks only.

- [Optional types and named/omittable call arguments](spec/27-optional-and-named-arguments.md): independent `?` positions, defaults, named binding and provenance; host tests do not certify guest support.

- [Immediate channel probes](spec/27-channel-immediate-probes.md): recoverable `Accepted`/`Full(T)`/`Closed(T)`, no waiter registration and affine ownership; host reference only.

- [Effects and lifetimes](spec/23-effects-and-lifetimes.md): typed CFG loans, latent effects, actor-domain retirement and proof gates; canonical bang ownership syntax and host-only contract evidence.

- [Markers, brands and structural identity v1](language/markers-brands-and-structural-identity-v1.md): proposed nominal tags, brand-preserving structural witnesses, opaque instance identity and [52 target-only cases](conformance/markers-brands-structural-identity-v1.json); no backend certification.

- [Structural tilde shorthand v1](language/structural-tilde-v1.md): candidate `~` synonym for `structural`, typed pattern matching and named/positional delimiter safety (**not guest-verified**).

- [Structural member witness matrix](language/structural-member-witness-v1.md): proposed interface, trait, class, struct, Record, Tuple and Map contracts; [43 host-only cases](conformance/structural-member-witness-v1.json) (not backend-executed).

- [Statement match arm delimiters v1](language/match-arm-delimiters-v1.md): per-arm `end` or braces, plus the outer match `end`; source-only structural cases remain unexecuted.

- [Anonymous structural shape types, singleton and union field values (proposed)](language/anonymous-structural-shapes-v1.md)

- [Anonymous structural shapes: source-only 50-case registry](conformance/anonymous-structural-shapes-v1.json) — proposed, not compiler-executed.

- [Atomics and receive-only serialization](spec/27-atomics-and-receive-only-serialization.md): `Atomic<T>`, memory order, concurrent receiver methods and serial receive admission; target only.

- [Typed enum patterns and aliases](spec/27-typed-enum-pattern-aliases.md): canonical target `on Run { ... } as r`, scoped type narrowing and borrows; no guest proof claimed.

- [AOT overloads, nested and binary patterns](spec/27-aot-overloads-nested-and-binary-patterns.md): static callable/class constructor selection, head/tail and byte/bit/packet matching; target contract, not guest parity.

- [Root Object and Actor lifecycle](spec/27-root-object-actor-lifecycle.md): target root APIs, deterministic cleanup, shutdown quiescence and no-GC limitations; host contract only.

- [Actor creation effect `spawns` v1](language/actor-spawns-effect-v1.md): explicit spawn-capable callable effects, nested actor parentage, tenant-scoped authorization, quotas, lifecycle fencing and 26 proposed conformance cases (19 source / 7 runtime). **Target proposal; no compiler or guest parity certified.**

- [Actor self-organization and telemetry sidecars v1](language/actor-self-organization-v1.md): proposed capability-scoped discovery, atomic child reconciliation, graph transactions and isolated observability sidecars. Bounded Node model tests are **HOST_ONLY**; compiler and runtime guest support remains unverified.

- [Implicit receiver and qualified calls v1](language/implicit-receiver-qualified-calls-v1.md): desired method-family precedence and distinct `self.`, `pkg::` and `imports::` lookup, including sealed-actor intrinsic protection. Its [26-case conformance matrix](conformance/implicit-receiver-qualified-calls-v1.json) and Node tests are **host-only**; real compiler/runtime/AOT parity is **not verified**.

- [Functors and nested ADTs](spec/23-functors-and-nested-adts.md): target exact mapped return types, nested Result/Option, transpose/flatten, ownership, and AOT proof gates. Host reference tests are not guest execution evidence.

- [Generic callable signatures v1](language/generic-callables-v1.md): target contract for `fnc foo<T>(...) : T { ... }`, `fnc foo<T>(...) -> T ... end`, bounded inference, named/defaulted type arguments, and full-AOT specialization. Its case registry is **NOT_EXECUTED**; compiler support remains independently gated.

- [Mailman actor delivery v1](language/mailman-actor-delivery-v1.md): candidate proof-gated ownership transfer, checked cross-actor leases, immutable sharing and deep-copy/copy-elision contract. [Host-only model fixtures](conformance/mailman-actor-delivery-v1.json) and [tests](tests/mailman-actor-delivery-v1.test.mjs); no compiler/runtime execution or backend parity claimed.

- [Single-threaded runtime mode v1](language/runtime-threading-mode-v1.md): canonical `--single-threaded` / `--max-threads-per-space=1` and `--mode=single-threaded` request at most one guest-executing OS thread per shared memory space. **PROPOSED:** SOURCE_FREE CLI reference tests are not guest-runtime execution or backend parity evidence.

- [Return-type `infer` / `typeof(binding)` v1](language/return-type-queries-and-inference-v1.md): TARGET contract for explicit return inference and compile-time binding-derived return types, preserving historical `typeof fnc` and `typeof value`. Host-only checks are not guest execution.

- [Compiler-generated proxy virtual interception candidate](language/class-proxy-virtual-interception-v1.md): typed virtual dispatch, one-shot continuation, ownership and effect-safety obligations; **not implemented or guest-verified**. Planned [58-case conformance matrix](conformance/class-proxy-interception-v1.json) is host-validated only.

- [Affine proxy proceed protocol](language/class-proxy-affine-proceed-v1.md): continuation state machine, typed short-circuit and failure-control obligations; **design only, not executable**.

- [ActorGroup typed pub/sub v1](language/actor-pubsub-v1.md): group membership is distinct from topic subscriptions; bounded RELIABLE atomic fan-out, affine cancellation and incarnation fencing are TARGET, not yet backend-verified.

- [Primitive, aggregate and object storage v1 — Java/LLVM](language/primitive-object-storage-java-llvm-v1.md): **draft target** for inline scalars, nominal Struct/structural Record, identity classes, actor-private heap handles and verified implicit borrowing. [30 target cases](conformance/primitive-object-storage-java-llvm-v1.json) are **NOT_EXECUTED** on Java and LLVM.

- [Collection storage, capacity and allocation contracts v1](language/collection-storage-contract-v1.md): **owner-directed design target** for value-descriptor collections, inline `Array<T,N>`/`FixedVector<T,N>`, bounded `SmallVector<T,N>`, checked geometric growth on `GrowableVector<T>`, and the frame/enclosing-value/allocator placement rule; fully monomorphized AOT lowering, no blocking acquire in a turn, and deadlock/race/starvation obligations are explicit. [30 target cases](conformance/collection-storage-contract-v1.json) are **NOT_EXECUTED** on every backend.

- [Control-loop and actor unmanaged memory v1](language/control-and-actor-unmanaged-memory-v1.md): **draft target** for separate control/actor Ref32 memory domains, versioned offset-vs-slot ABIs, unmanaged JVM/.NET guest payloads and measured zero-managed-allocation hot paths; no backend certification.

- [Hybrid actor memory v1 — 32/64/128-bit extensibility](language/hybrid-actor-memory-v1.md): **draft target** preserving the Ref32 offset8+1 layout while permitting explicitly versioned extended heaps, native pointers, SIMD and capability profiles; guest parity unverified.

- [Fresh return types v1](language/fresh-return-types-v1.md): candidate `new T` and `new unique T` provenance and ownership rules, including stronger Copyable return contracts. Host-only oracle; no Java/LLVM/.NET compiler support claimed.

- [Copyable / DeepCopyable shallow-and-deep v2](language/copyable-ownership-v1.md): candidate Object and interface contracts for shallow `copy!` / `.copy()` and graph-deep `copy!!` / `.copy_deep()`, array/collection copying, per-recipient actor isolation, AOT-generated inherited/private-field copy plans, share-permission checks, override hooks and fail-closed diagnostics. Its checked-in tests are **host-only**; backend guest execution is **not verified**.

- [Maybe/else with lexical defer v1](language/maybe-else-defer-v1.md): contextual `do maybe` / `return maybe`, exhaustive value-failure `else`, and body cleanup before handler; **design proposal, not compiler certified**.

- [Persistent immutable collections v1](language/persistent-immutable-collections-v1.md): constexpr Vector, nonmutating updates, distinct collection identities and explicit ownership proof; backend registry remains NOT_EXECUTED.

- [Static imports v2](language/static-imports-v2.md): namespace-default syntax (`namespace`/`ns`), explicit `module` kind, URL dependency sources, scoped identities, alias graphs and offline AOT target; existing v1 profiles are migration-gated.
- [Default namespace imports and re-exports v1](language/default-namespace-and-reexports-v1.md): `import default as name from pkg '...'`, the `default` manifest entry and `export pub <kind> name from "..."`; target, NOT_EXECUTED.
- [Import path resolution v1](language/import-path-resolution-v1.md): exact letter case, package boundaries, symlinks and `+` paths, with one answer on every platform; target.
- [Package dependencies v1](language/package-dependencies-v1.md): the `[dependencies]` table, `.atto.lock`, and which folder a `pkg` import names; target.
- [Package sources and authority v1](language/package-sources-and-authority-v1.md): `pkg:npm` and named sources, who may publish a name, and what is checked before a download is trusted; target.
- [ATTO_PATH v1](language/atto-path-v1.md): the environment variable that lists extra package folders; target.
- [Dependency folder v1](language/dependency-folder-v1.md): links in `~/.atto/deps` into zed-pkg's store, the `deps:` lock source, and atto-venv environments; target.
- [Ignore files v1](language/ignore-files-v1.md): `.atto.ignore` and `.atto.ignore.txt`, which list files the tools skip and publishing leaves out; target.
- [Several packages in one folder v1](language/several-packages-in-one-folder-v1.md): a library, CLI, app and daemon in one repository root, and the `.atto.daemon.toml` manifest; target.
- [Import selectors v1](language/import-selectors-v1.md) and [named implementation selection v1](language/named-implementation-selection-v1.md): proposals.

- [TenantVM terminology](spec/tenant-vm-terminology.md): canonical per-tenant execution boundary and historical identifier compatibility; target terminology, not sandbox certification.

- [Ownership vocabulary v1](language/ownership-vocabulary-v1.md): canonical `borrow!`, `take!`, `share!`, `copy!`/`copy!!`; legacy `rt` ownership aliases and independent checked-handle admission.

- [Exceptional bang spellings v1](language/exception-control-bang-spellings-v1.md): canonical `trap!` / `throw!` / `raise!` / `panic!` target spellings with bare migration aliases; no compiler certification.

- [Cross-backend semantics reconciliation v1](language/cross-backend-semantics-reconciliation-v1.md): November 23 target decisions and independent backend admission boundaries.

- [Canonical Boolean operators v1](docs/CANONICAL_BOOLEAN_OPERATORS_V1.md): strict bool `&&`, `||`, and `Xor(bool,bool)`; historical spellings require explicit migration.

- [Checked int.parse Result v1](language/int-parse-result-v1.md): signed-i64 parsing to Result<int,Error> with deterministic bounded ASCII admission; target-only until compiled-guest evidence.

- [Virtual hardware v1](proposals/virtual-hardware-v1.md): draft device declarations, typed ports, and simultaneous state updates for a single-clock software simulation target.

- [Keyword roles and syntax highlighting taxonomy](spec/23-keyword-taxonomy-and-highlighting.md) records proposed editor metadata and links the documented lexer inventory.

- [Bitwise operators and directional streams v1](language/bitwise-and-stream-operators-v1.md): int-only `& | ^^ ~`, statement-return `^`, checked triple shifts `<<< >>> ashr`, and typed I/O `<< >>`; target semantics, not backend parity.

- [Trap Option normalization v2](language/trap-option-normalization-v2.md): owner-directed default direct-Option normalization (`Some` → `Ok`, `None` → distinct typed `Err`), preserving existing Result and nested payloads; [32 target cases](conformance/trap-option-normalization-v2.json), NOT_EXECUTED. [Trap-to-Result v1](language/trap-result-v1.md) retains historical Option-preserving examples and the existing ordinary throw/cleanup contract.

- [File/module `define const` v1](language/file-module-const-v1.md): unconditional static immutable bindings using `=` or `as`; constexpr folds at compile time, direct `os.read_env("KEY")` is evaluated exactly once at runtime initialization. **Proposal; backend guest execution not yet verified.**

- [Callable aggregate parameter patterns v1](language/callable-aggregate-patterns-v1.md): draft unary tuple and named-field patterns, nominal visibility, nested projections, root arity and ownership gates; compiler parity unverified.

- [Tuple destructuring, mutability and aliasing v1](language/tuple-destructuring-v1.md): accepted target syntax for mixed per-element `let`/`val`/`const`/`mut` bindings, explicit binder lists and `as foo` root aliases; compiler/guest support not yet verified.
- [Typed std.pattern fragments v1](language/typed-pattern-fragments-v1.md): additive compile-time-only pattern.of<T> proposal, safe literal grammar, contextual typing, borrowed rest captures and separate runtime parse design; host-only reference checks, compiled guest and backend parity NOT_VERIFIED.
- [Structural sequence matching v2](language/sequence-pattern-matching-v2.md): proposed canonical bare `...` rests, counted `...(3 of int, 3 of bool)` segments, type/value tests and anchored bindings. Its checked-in tests are **host-only**; guest compilation and cross-backend parity are **not verified**.
- [Historical sequence matching v1](language/sequence-pattern-matching-v1.md): retains the superseded `..._` / `_...` convention and old reference tests for migration review.
- [AOT compile-time reflection, C layout and safe FFI v1 candidate](language/compile-time-reflection-ffi-layout-v1.md): bounded compile-time-only descriptors, static serializer generation, target-specific C ABI layout checks, explicit FFI ownership/effects and callback prohibition in v1. **Proposal / source-free tests only; no compiler or guest-AOT verification.**

- [Visibility, foreign linkage and final fields v1](language/visibility-linkage-and-final-v1.md): distinguish internal, external, protected and final; includes fail-closed browser frontend matrix. Native link parity remains unverified.
- [Namespaced and module exports v1](language/namespaced-exports-v1.md): explicit `export pub module`, qualified member access, source namespace identity, package gates and negative cross-file cases. This is a target contract; linker and native guest parity are **not verified**.
- [Duration, timers and sleep v1](language/timers-and-sleep-v1.md): target `Duration`, `await sleep(...)`, `sleep_blocking(...)`, monotonic deadlines, cancellation and fiber-admission. Host-only reference tests; no compiler or guest execution claim.

- [Suspension effect alias v1](language/susp-effect-shorthand-v1.md): `susp` is canonical for `suspends`; both have identical suspension effects, including on lambda and callable type syntax. Runtime and multi-backend parity require separate evidence.
- [Shared ownership and explicit guards v1](language/shared-ownership-and-guards-v1.md): TARGET semantics for canonical `share!` (legacy `rt share` is compatibility-only; frozen sharing) and separately synchronized `RwLock<T>` mutation; **not compiler certified**.

- [Class field binding defaults v2](language/class-field-binding-defaults-v2.md): canonical implicit `val` for ordinary class fields, explicit `let` for writable bindings; replaces historical v1 implicit-`let` rule. Focused Rust/browser guest execution verified; cross-backend and package-linker parity remain pending.
- [Class field binding defaults v1 (historical)](language/class-field-binding-defaults-v1.md): previously adopted `let` default, retained for migration and explicit supersession tracking.

- [Implicit argument borrowing v1](language/implicit-argument-borrow-v1.md): target non-owning default for nonprimitive call arguments, checked mutable loans, explicit ambiguous cases and breaking ownership migration (not yet compiler-certified).

- [Struct field equals initializer v1](language/struct-field-equals-v1.md): restricted `StructName(field=value)` with checked name resolution, ordinary-call rejection, and source-order safety (TARGET / NOT EXECUTED).
- [Struct construction and attached behavior v2](language/struct-construction-v2.md): proposed fixed-arity exact-type struct overloads, contextual `make`, static factories and delegation; [38 target sources](conformance/struct-construction-v2.json) and a bounded [host-only model](tests/struct-construction-v2.test.mjs). Guest/compiler/native AOT execution remains NOT_EXECUTED.

- [Out-of-line receivers, constructors and protected class state v1](language/out-of-line-receivers-constructors-and-state-v1.md): TARGET declaration/linkage semantics for class and struct receiver methods, typed constructors, and guarded per-instance class state. Accompanying source-only cases are **not compiler/guest execution evidence**.

- [Class-field visibility v1](language/class-field-visibility-v1.md): canonical `pub[pkg]`, explicit and implicit `private`, and immutable-by-default class fields; cross-package linker tests and multi-backend guest validation remain pending.

- [Explicit callable return types v1](language/explicit-callable-return-types-v1.md): every named callable declares a concrete result (including `void`) or explicitly opts into `infer`; omissions are errors. Target contract; backend parity unverified.

- [Return-first and begin/end callable syntax v1](language/return-first-and-begin-callables-v1.md): accept `fnc int <- name(args)` and bare `int <- name(args)` plus brace, `begin`/`end`, and statement/`end` bodies (target; backend parity pending).

- [Freestanding core / alloc / std v1](language/freestanding-library-layers-v1.md): proposed three-layer dependency and bare-metal link contract; **not compiled-guest verified**.

- [Identity-free value classes v1](language/value-classes-v1.md): **proposed** nominal value types, immutable construction, equality/copying, AOT and fail-closed gates. No backend guest conformance is verified. See [conformance PR #57](https://github.com/atto-lang/atto-platform-conformance/pull/57).

- [Failure capabilities v1](language/failure-capability-interfaces-v1.md): proposed `Throwable`, `Raisable`, and `Panicable` nominal contracts for `throw` / `raise` / `panic`; no executable-backend parity claim.

## Chapter index

Numeric chapter prefixes are historical and may be shared by multiple documents; the full path identifies each document. This index does not change normative precedence or renumber references.

Chapter IDs with a letter suffix identify existing companion chapters within the same numbered group. Stable file paths and original heading anchors are retained for cross-repository references.

| Chapter | Document |
| --- | --- |
| 00 | [scope and status](spec/00-scope-and-status.md) |
| 01 | [source and syntax](spec/01-source-and-syntax.md) |
| 02 | [types and patterns](spec/02-types-and-patterns.md) |
| 03 | [functions and effects](spec/03-functions-and-effects.md) |
| 04 | [ownership and memory](spec/04-ownership-and-memory.md) |
| 05 | [actors and state](spec/05-actors-and-state.md) |
| 06 | [async and scheduling](spec/06-async-and-scheduling.md) |
| 07 | [errors and failure](spec/07-errors-and-failure.md) |
| 08 | [isolation and permissions](spec/08-isolation-and-permissions.md) |
| 09 | [modules and aot](spec/09-modules-and-aot.md) |
| 10 | [dop and realtime](spec/10-dop-and-realtime.md) |
| 11 | [conformance](spec/11-conformance.md) |
| 12 | [open questions](spec/12-open-questions.md) |
| 13 | [supervisor hierarchies](spec/13-supervisor-hierarchies.md) |
| 14 | [actor pipeline factories](spec/14-actor-pipeline-factories.md) |
| 15 | [nested actor pipelines](spec/15-nested-actor-pipelines.md) |
| 16 | [lexical and grammar reference](spec/16-lexical-and-grammar-reference.md) |
| 17 | [primitives and core types](spec/17-primitives-and-core-types.md) |
| 18 | [runtime guarantees](spec/18-runtime-guarantees.md) |
| 19 | [observed status 2026 11 03](spec/19-observed-status-2026-11-03.md) |
| 20 | [virtual actors directory inspection](spec/20-virtual-actors-directory-inspection.md) |
| 21 | [semantic floor and parity](spec/21-semantic-floor-and-parity.md) |
| 22 | [canonical removed operators](spec/22-canonical-removed-operators.md) |
| 22a | [concurrency and shared ownership](spec/22-concurrency-and-shared-ownership.md) |
| 22b | [durable actors and storage](spec/22-persistent-actors-and-storage.md) |
| 23 | [browser compiler profile](spec/23-browser-compiler-profile.md) |
| 23a | [effects and lifetimes](spec/23-effects-and-lifetimes.md) |
| 23b | [functors and nested adts](spec/23-functors-and-nested-adts.md) |
| 23c | [keyword taxonomy and highlighting](spec/23-keyword-taxonomy-and-highlighting.md) |
| 23d | [pull push and lazy collections](spec/23-pull-push-and-lazy-collections.md) |
| 23e | [range iteration and value blocks](spec/23-range-iteration-and-value-blocks.md) |
| 24 | [aot zero gc controlled dynamism](spec/24-aot-zero-gc-controlled-dynamism.md) |
| 25 | [receive invocation stacks](spec/25-receive-invocation-stacks.md) |
| 26 | [bytes and async tcp](spec/26-bytes-and-async-tcp.md) |
| 27 | [actor heaps stacks and hot upgrade](spec/27-actor-heaps-stacks-and-hot-upgrade.md) |
| 27a | [aot overloads nested and binary patterns](spec/27-aot-overloads-nested-and-binary-patterns.md) |
| 27b | [atomics and receive only serialization](spec/27-atomics-and-receive-only-serialization.md) |
| 27c | [channel immediate probes](spec/27-channel-immediate-probes.md) |
| 27d | [collection layout named generics](spec/27-collection-layout-named-generics.md) |
| 27e | [conditional expression modes](spec/27-conditional-expression-modes.md) |
| 27f | [implicit const and const mut](spec/27-implicit-const-and-const-mut.md) |
| 27g | [inferred lifetimes](spec/27-inferred-lifetimes.md) |
| 27h | [inverted structs classes aot jit](spec/27-inverted-structs-classes-aot-jit.md) |
| 27i | [loops and iteration](spec/27-loops-and-iteration.md) |
| 27j | [optional and named arguments](spec/27-optional-and-named-arguments.md) |
| 27k | [root object actor lifecycle](spec/27-root-object-actor-lifecycle.md) |
| 27l | [telemetry source identity and tracing](spec/27-telemetry-source-identity-and-tracing.md) |
| 27m | [typed enum pattern aliases](spec/27-typed-enum-pattern-aliases.md) |
| 27n | [value conditionals and do if](spec/27-value-conditionals-and-do-if.md) |
| 28 | [explicit initialization no implicit defaults](spec/28-explicit-initialization-no-implicit-defaults.md) |
| 28a | [fatal fault containment evidence](spec/28-fatal-fault-containment-evidence.md) |
| 29 | [dual-form guard and flow narrowing](spec/29-guard.md) |

## Validation

Validation should rely on checked-in tests and exact-commit CI results. When reporting parity, distinguish **passed**, **failed**, **unsupported**, and **not executed**. Avoid inferring guest-runtime support from host-only tests.

## Semantic hardening audit (2026-11-04)

The [2026-11-04 semantic hardening audit](docs/audit/2026-11-04-spec-hardening.md) distinguishes adopted rules from proposals and documents outstanding compiler parity checks.

## Status and development

This README records the intended role of this repository; it is not a claim of feature completeness. Consult the source tree and workflow files for actual implementation and verified build commands. Contributions should preserve compatibility with the canonical language contract.

## Ecosystem

- [AttoLang](https://github.com/atto-lang)
- [Language specification](https://github.com/atto-lang/atto-spec)
- [Cross-platform conformance](https://github.com/atto-lang/atto-platform-conformance)

## Repository ownership and contribution routing

**Belongs in this repository:** Normative AttoLang grammar, types, effects, ownership/borrowing, actors, concurrency, diagnostics and versioned language-change proposals.

**Belongs elsewhere:** Backend-specific implementations or host shims; implement in `atto-source.*`, share cross-backend fixtures with `atto-platform-conformance`.

**Safety and verification boundary:** Require explicit migration and negative cases for no implicit conversions, no operator overloading, forbidden percent/power operators, no auto-flattening of nested Option/Future, and critical/suspends admission.

This repository is the normative AttoLang (`.atto`) specification; migration-era syntax is not automatically part of current supported semantics.

Changes asserting compiler/runtime support must identify the exact source head, target, toolchain, executed positive and negative guest tests, and failure/unsupported status; an empty CI step list is **not executed**. Documentation records responsibility, **not** a claim of feature completion.

## Repository capability inventory v1 (advisory)

This repository defines [the repository-capabilities contract](contracts/repository-capabilities-v1.schema.json) so ecosystem discovery tools can distinguish implemented code from README-only scaffolds without fabricating build or guest-execution claims.

Each participating repository can publish a root-level `atto-capabilities.json` containing its exact `atto-lang/<name>` identity, role, `scaffold` or `implementation` source state, per-feature status and any evidence metadata. A **scaffold must report every feature as `not_executed` with no evidence**. All manifests are `NOT_CERTIFIED`; even a syntactically accepted evidence record is not independently verified.

The offline validator and test suite require only Node.js:

```sh
node scripts/validate-capabilities.mjs atto-capabilities.json --repo atto-lang/atto-spec
node --test tests/repository-capabilities.test.mjs
```

Actual compiler, actor isolation, AOT and multi-backend parity claims require separate exact-commit executed guest receipts and independent review; this inventory never replaces those gates.

- [Opaque newtypes, bounded values and const generics v1](language/opaque-newtypes-bounds-const-generics-v1.md): TARGET nominal scalar identities, checked ranges and compile-time shape/layout arguments, with [machine-readable vectors](contracts/opaque-newtypes-bounds-const-generics-v1.json) and **host-only** proof tests. No compiler/backend guest parity claimed.

- [Checked owned Dyn interface erasure v1](language/checked-owned-dyn-erasure-v1.md): defines constructor, checked `(take! owner) as Dyn<I>`, and contextual `take!` equivalence; Rust/browser implementation draft remains unexecuted on current head, all other backends unverified.

## Rule registry and cross-toolchain conformance

- [Specification framework](language/specification-framework-v1.md): rule identity, edition/profile authority, governance and formatter safety laws (proposed protocol; NOT a backend proof).
- [Machine-readable rule index](contracts/specification-rules-v1.json): stable rule IDs and formatter target vectors linking existing language clauses to conformance; **not yet executable guest certification**.
- [Formal refinement obligations](formal/specification-refinement-obligations-v1.md): parse, type/ownership, actor, formatter and compilation proof targets.
- [Host-only registry tests](tests/specification-framework-v1.test.mjs): checks traceability and negative vectors; does not execute compilers or formatters.

`atto-format` (current AttoLang formatter) and its pre-migration predecessor (not the recommended tool for new AttoLang projects) are independent consumers of this specification and must separately report parser/semantic round-trip evidence. Runtime/guest results belong in `atto-platform-conformance`, with exact SHA provenance. Do not infer parity from file presence or source-only CI.

- [Reference capabilities v1](language/reference-capabilities-v1.md) and [target conformance registry](conformance/reference-capabilities-v1.json): proposed Pony-inspired `iso`/`val`/`ref`/`box`/`trn`/`tag` authority algebra, Atto scoped read/write leases, closure/graph safety, distributed-domain separation, formal invariants and exact-head execution gates. **PROPOSAL / NOT_EXECUTED**; no parser syntax, runtime ABI or backend parity is claimed.
