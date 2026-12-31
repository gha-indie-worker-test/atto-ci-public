# Complete Callable Semantic Contracts (CCSC)

Status: AI-assisted proposal for maintainer review. User design directive: Atto never goes colorless. Every fnc, mtd and routine carries full semantic information. Execution polymorphism must preserve coloring, not erase it.

## Contract model
Every callable declaration and callable type must have a complete statically resolved semantic contract (or explicitly bound contract parameters in generic code). No unknown effect is silently treated as absent. Public signatures must expose the contract; inference may compute/check it but must not conceal it. Exact source syntax and explicit-default policy require specification review.

Contract dimensions include suspension, thread blocking, I/O and other effects, allocation and region, ownership/borrowing/transfer, capability requirements, actor and TenantVM isolation, determinism, cancellation and cleanup, failure, callback invocation cardinality, durability/replay and timing/budget guarantees. Distinguish proven absence, permitted behavior, conditional behavior and unknown/unverified behavior. A timing bound is not inferred merely from purity.

## Invariants
- CCSC-001: fnc, mtd and routine all carry complete contracts; no implicit colorless callable.
- CCSC-002: transitive calls must satisfy declared contracts; recursion uses sound fixed-point analysis. Effect handlers may discharge only the effects they actually handle.
- CCSC-003: generic associated types and associated effects may parameterize execution; specialization resolves or preserves sound bounds for every dimension.
- CCSC-004: closures, lambdas, callbacks, function pointers, trait/interface/class dispatch, structural typing and impl resolution preserve contracts; subtyping must not widen effects or weaken promised guarantees unsafely. Capture ownership and callback cardinality remain checked.
- CCSC-005: suspension and blocking are distinct. Offloading blocking work to a pool exposes submission, suspension and worker effects; it does not make the worker pure or nonblocking.
- CCSC-006: actor, TenantVM and remote calls preserve domain-aware ownership, capability and transport contracts. Trusted actors need not belong to a TenantVM.
- CCSC-007: FFI and opaque implementations require explicit validated contracts or conservative restrictions; no unchecked purity or nonblocking claim.
- CCSC-008: optimization, AOT lowering, linking and dynamic dispatch preserve contracts; no interpreter or tracing GC dependency.
- CCSC-009: cancellation, failure and resource retirement preserve ownership and exactly-once cleanup obligations; distinguish invocation count from completion count.
- CCSC-010: deterministic/replay and real-time profiles reject incompatible effects or unproven required guarantees.

## Execution polymorphism
Generic associated types can express output families such as Result<T>, Future<Result<T>>, ActorReply<T> and DurableTask<T>. Associated effects and ownership constraints must describe the selected executor, including effects of constructing, polling, awaiting, cancelling and dropping its output where applicable. A future's construction need not suspend; awaiting may. Generic bodies are checked against declared bounds; dynamic dispatch uses a sound contract envelope. No abstraction hides blocking, suspension or security-boundary crossing.

Sans-I/O protocol state machines may return typed actions for separate transport adapters. Pure transition logic and effectful adapters have distinct contracts. Deterministic simulation is not permission to perform real I/O.

## Compiler representation
Parsed AST -> resolved AST -> typed HIR -> ownership MIR -> verified MIR -> backend IR -> executable. Preserve canonical contract metadata through all stages, callable type identity/compatibility, module interfaces, ABI and IDE diagnostics. Use AOT specialization, static dispatch and continuation lowering where legal; compiler-managed reclamation, no tracing GC. Diagnostics identify violated dimension, originating callee and transitive call path. Distinguish static proof from runtime enforcement for dynamic capability checks.

## Planned conformance matrix (not executable evidence)
| ID | Positive | Negative |
|---|---|---|
| CCSC-001 | complete contracts for all three callable kinds | missing/unresolved contract |
| CCSC-002 | valid transitive effects and verified handler | hidden I/O through recursion |
| CCSC-003 | blocking and async GAT specialization | erased associated effects or unsatisfied bound |
| CCSC-004 | compatible closure/trait/interface dispatch | effect widening, invalid capture, callback cardinality violation |
| CCSC-005 | explicit blocking-pool offload | blocking scheduler lane, hidden suspension |
| CCSC-006 | authorized actor and guest calls | unauthorized transfer, stale capability, escaping borrow |
| CCSC-007 | validated FFI contract | opaque function claimed pure without evidence |
| CCSC-008 | AOT specialization preserves contracts | optimizer introduces forbidden effect or interpreter fallback |
| CCSC-009 | cancellation-safe retirement | double cleanup, leaked capture, invocation count mismatch |
| CCSC-010 | deterministic simulation and verified budget | real I/O in deterministic profile, unproven required deadline |
Test construction vs await/poll/drop effects, generic and dynamic dispatch, separate compilation and ABI mismatch, single/multithread guests, and all supported backend profiles. Add positive/negative .atto fixtures and stable diagnostic IDs after grammar approval; Rust-only tooling. Record exact head, backend, runner steps, artifacts and results. Missing implementation is NOT_IMPLEMENTED; absent/zero-step run NOT_EXECUTED; incomplete coverage PARTIAL; actual failure FAILED; evidenced passing coverage VERIFIED. No documentation-only parity claims.

Related: actor-domain ownership proposal https://github.com/atto-lang/atto-spec/pull/1119; Rust GAT background https://blog.rust-lang.org/2022/10/28/gats-stabilization/.
