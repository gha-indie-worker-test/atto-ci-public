# Compiler-guided semantic completion and recovery obligations v1

**Status: TARGET, design only; no compiler or guest execution evidence.**
Extends the Agent Profile in atto-spec#456; consumes, rather than redefines, checked error-region semantics proposed in #455, gradual verification #424 and the existing checked-failure declarations, pipeline-effect proof, and trap-to-Result contracts. No new language syntax, implicit recovery, or guest runtime capability is ratified here.

## Research precedents and decisions
- [GHC typed holes](https://downloads.haskell.org/ghc/9.8.1-alpha1/docs/users_guide/exts/typed_holes.html): expected type, contextual bindings and valid refinement fits. Prefer editor-only placeholders initially; an incomplete program cannot emit a runnable artifact.
- [Idris 2 multiplicities](https://idris2.readthedocs.io/en/latest/tutorial/multiplicities.html): resource-aware hole context. Atto adds loan/place state, checked-result disposition, actor capabilities and suspension constraints to each candidate.
- [Koka effects](https://koka-lang.github.io/koka/doc/book.html), [Swift typed throws](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0413-typed-throws.md), [Zig errors](https://ziglang.org/documentation/master/): polymorphic typed effects, error bounds and failure cleanup. Preserve Atto's independent throw/raise/panic channels and returned Result/Option values.
- [Rust JSON diagnostics](https://doc.rust-lang.org/nightly/rustc/json.html): structured spans and suggestion applicability. Applicability is not evidence of business correctness or user authorization.
- [Pony capabilities](https://tutorial.ponylang.org/capabilities/reference-capabilities.html), [OCaml one-shot continuations](https://ocaml.org/manual/5.3/effects.html), [Erlang supervision](https://www.erlang.org/doc/system/sup_princ.html): isolation, linear continuation ownership and bounded restarts; no adoption of host memory/GC assumptions.
- [Dafny contracts](https://dafny.org/dafny/DafnyRef/DafnyRef.html): distinguish type/effect checking from verified postconditions, frames and termination.
- [PLDI 2025 type-constrained generation](https://doi.org/10.1145/3729274): incremental type checking during generation. Begin with bounded typed completion, not a promise that arbitrary model output can be proved correct.

## Single source of semantic truth
The compiler is authoritative for parsing, resolution, types, effect inference, ownership and admitted capabilities. AttoIndex is a read-only snapshot-aware discovery layer, not a type checker, evaluator, edit executor or proof authority. Use a versioned extension or separate protocol instead of silently appending record kinds to the closed facts-v1 schema. Static facts, observed coverage and independently checked proof receipts have different authority.

A completion request binds schema revision, workspace/source digest, dependency/interface fingerprint, compiler build, backend capability profile, configuration, resolved file/site, expected source bytes and analysis revision. Return explicit stale, partial, unsupported, unknown, or budget-exhausted states; never turn absence of evidence into an empty obligation set. Snapshot IDs are scoped to actual inputs; stable logical IDs are not assumed equal to backend-local IDs. Exact checked results must be invalidated on any relevant dependency or configuration change.

## Typed completion contract (abstract, not grammar)
The compiler's editor-only partial-program representation associates each hole with:
- expected value type and nominal/structural identity, generic constraints, accessible imports and resolved candidates;
- live bindings and field-sensitive loans, moved/uninitialized places, required ownership/borrow mode, lifetime and actor-domain constraints;
- permitted effect upper bounds, already active handler/cleanup context, suspension admission and capabilities;
- checked-value disposition obligations, outstanding task/handle ownership and proof obligations; explicit unknowns;
- evaluation-order and argument-label constraints, expected source hashes, diagnostic provenance.

Completion returns bounded candidates with resolved target IDs, expression/edit proposal, required imports, inferred return/effect summary, ownership changes, outstanding obligations, proof status, and dependencies. Classify candidates CHECKED (passes the stated checks in the exact speculative context), CONDITIONAL (additional declared constraints), REJECTED, or UNKNOWN. CHECKED is not a proof of correctness. Ranking is outside semantic authority; no fabricated API, shadowed name, unavailable backend feature, implicit move, hidden effect widening, or silent fallback may be presented as checked. Contextual typing must validate interacting arguments and all holes together; locally valid fills can be jointly invalid. A budget cutoff is incomplete, not an exhaustive negative result.

The checker uses a persistent incremental front end with bounded speculative sessions and discardable state. The editor may retain partial ASTs and diagnostics; normal builds must reject unresolved holes before executable IR/artifact admission. No runtime hole trap, dynamic eval, guest JIT fallback or added guest GC. Generated candidate code may be type checked in a speculative compiler context but is never executed by the discovery endpoint.

## Error obligations as completion constraints
A callable summary has separate nominal upper-bound sets for throws, raises, panics; an independent suspension effect and other capability/effect dimensions; returned Result/Option and latent task outcomes remain values/obligations. Use the existing canonical syntax (including @Throws/@Raises/@Panics where admitted); do not change suspension, prefix defer/recover registration, trap! one-layer semantics, or catch/trap-before-recover ordering. Effect variables are abstract compiler terms until grammar approval. Inference is monotone over SCCs, and unknown/foreign calls cannot be assumed pure. Inserting a catch, trap, retry, default, or acknowledgment to satisfy a type is not an automatic repair: it may change failure policy or discard a required obligation.

A completion for a fallible call must distinguish:
1. return/propagate the original Err through compatible ? and cleanup;
2. handle an ordinary throw with an eligible catch or trap (trap introduces a checked result);
3. fulfill an explicitly authorized recovery policy for raise; a delegated cursor is not discharge;
4. route panic to actor supervisor/root containment, never an actor-local catch;
5. leave a recovery proof obligation unresolved when invariants or external commit status are unknown.
An explicit error disposition is separate from ownership of error payload bytes. Aliases, storage, logs, broad matches, and captured closures do not by themselves discharge it. Matching may be type-exhaustive but still fail recovery postconditions. Cancellation is a separate terminal race and no proof implies unconditional environmental progress.

## Diagnostics and edit transactions
Emit versioned stable diagnostic ID, severity, primary span (or explicit unknown), related resolved symbols/spans, expected/actual types and effect/ownership/obligation summaries, applicable specification revision, and candidate fixes with applicability and semantic impact. Prefer structured reason codes over scraping text; no position fabricated when unavailable.

Separate a read-only edit plan from an authorized application. Plan identifies exact source digests, resolved identities and affected references; validate imports, labels, visibility, evaluation order, effects, actor boundaries, loan state, profile and contract obligations. A change that widens public effects, introduces retry or acknowledgment, weakens a contract, or changes supervision/ownership policy requires explicit review; never label it machine-applicable merely because compilation succeeds. Apply atomically against unchanged bytes, recheck impacted dependency closure, rollback on validation failure, and do not publish or execute artifacts as part of discovery. Record exact candidate and checks. No shell, raw SQL or unrestricted mutation in query protocol.

## Acceptance matrix (all proposed, NOT_EXECUTED)
| ID | Requirement |
| --- | --- |
| C01 | Hole sees lexical shadowing and resolved accessible imports only |
| C02 | Expected generic/nominal type rejects superficially similar type |
| C03 | Consumed/moved value excluded; borrowing preserves live loan state |
| C04 | Two individually valid hole fills jointly violate an affine obligation; combined check rejects |
| C05 | Later argument evaluation cannot violate an earlier borrow |
| C06 | Callback effect variable instantiated; unknown callback is not pure |
| C07 | Ordinary throw rejected in explicit empty throws contract |
| C08 | Trap catches only ordinary throw and produces the existing Result obligation |
| C09 | Raise/panic candidate cannot be silently converted to catch/Result |
| C10 | Assignment or log of Result alone cannot close obligation |
| C11 | Recovery branch with restored type but invalid invariant remains unproved |
| C12 | Latent task error and suspension checked at proper join boundary |
| C13 | Unresolved editor holes fail before normal artifact admission |
| C14 | Stale source/dependency/config/analysis fingerprint invalidates candidate |
| C15 | Truncated search returns incomplete rather than no valid candidate |
| C16 | Unsupported backend never returns CHECKED for unavailable feature |
| C17 | Public effect widening and error suppression require review |
| C18 | Rename collision, changed bytes or failed recheck abort atomic edit |
| C19 | Canonical diagnostics match IDs and semantic meaning across backends |
| C20 | Index/completion enabled vs disabled leaves admitted guest semantics and artifact policy unchanged |
| C21 | Speculative checker failure does not pollute durable index or ordinary builds |
| C22 | Typed-hole candidate cannot acquire unauthorized actor capability |
| C23 | Error cleanup/recovery registration follows actual path and preserves original incident |
| C24 | Duplicate or missing origin/obligation facts cannot qualify a proof |

Use same-byte positive/negative .atto and editor protocol fixtures; negatives assert diagnostics and no guest artifact. Start with Rust/Java producer adapters, then expand to all Tier-1 targets. Proofs require checked witnesses and exact source/compiler/tree/config; host tests are not guest evidence. Sealed full guest AOT and zero guest tracing-GC are distinct from host process GC claims.

## Benchmark design
Evaluate paired tasks (API discovery, pure function, actor protocol, ownership repair, checked error/recovery, semantic refactor) with frozen task splits and compiler versions. Compare text-only, diagnostics-only, semantic-query, and typed-completion variants using identical model/context/tool/token/time budgets and hidden tests. Report first-attempt compilation, semantic success, unresolved obligations, unsafe-policy changes, repair iterations, tool calls/tokens, latency, peak memory, incremental invalidation correctness, and cross-backend outcomes. Compare with Rust, Go, Java and TypeScript on equivalently specified tasks without assuming training-data parity. Report sample sizes, uncertainty, skipped cases and limitations. Never use compile rate alone as correctness or publish invented performance improvements.

## Implementation order and non-goals
1. Stabilize #456 registry and #455 effect/recovery boundaries, review independently; extend existing index query and diagnostic protocol with explicit versioning.
2. Implement read-only expected-type/context requests and deterministic checked fits using the existing compiler front ends; no new surface hole spelling required.
3. Add multi-hole ownership/effect validation, precise stale/budget semantics and cross-backend fixtures.
4. Add scoped edit planning/application in a separate opt-in tool; proof/counterexample linkage and benchmark harness.
5. Qualify exact-head compiler and native guest runs, optimizer parity and independent proof receipts. Zero-step CI is NOT_EXECUTED.

No new runtime API, source syntax, implicit Result lifting, generic unrestricted effect handlers, or universal proof of recovery is proposed. All implementation, benchmarks, conformance and formal verification remain unexecuted in this design PR.
