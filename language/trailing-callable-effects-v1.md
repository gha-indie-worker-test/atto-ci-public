# Trailing callable effect clauses v1

**Status: owner-directed draft target; grammar extensions and compiled guest behavior NOT_EXECUTED.** Companion to [explicit concurrency and progress target](explicit-concurrency-progress-v1.md), [unified effects](unified-inferred-effects-v1.md), [flexible headers](java-style-failure-signature-bodies-v1.md), [effects and lifetimes](../spec/23-effects-and-lifetimes.md), [spawns](actor-spawns-effect-v1.md) and [actor state](actor-attached-state-and-lifecycle-v1.md). This proposal reconciles, not replaces, existing syntax.

## Source contract

The owner requested a comma-separated trailing effect clause after the signature and before `begin` or `as`. Preserve existing prefix `susp`/`suspends`, typed failure clauses, annotations, `using`/`with` and structured effects/budget maps. Preserve mandatory explicit return types, visibility, receiver spelling, and body edition. Candidate examples (alternatives, not overloads):

```atto
fnc foo() -> int
    throws, suspends
begin
    return 42;
end
```

```atto
fnc foo() -> int
    throws, suspends
as
    return 42;
end
```

`as` is an explicit proposed callable body opener here; existing declaration-level `as` and other callable bodies stay unchanged. No implicit return or comma-body reinterpretation. Existing brace, begin and :: families remain valid where their existing grammar permits them. In the first implementation accept contextual trailing atoms only within the checked callable header, not general expression or identifier positions. Keep typed lists such as `throws IOError, ParseError` and `throws(IOError, ParseError), suspends`: consume balanced type syntax and distinguish comma before an effect atom from comma before another type by grammar, not arbitrary lookahead or capitalization. Unknown or ambiguous headers reject, with a targeted diagnostic. No clauses after body opening; no duplicate return, contradictory bounds or duplicate declarations of a semantic effect. Duplicate aliases within or across prefix and trailing clauses reject, but equivalent separate declarations have the same callable type, effect row and ABI. No effect-only overloads. Preserve original spelling and body delimiter in formatting by default.

Bare `throws`, `raises`, `panics` are candidate explicit coarse upper bounds on the corresponding existing typed Error family, never an untyped exception ABI or a replacement for typed declarations. Exact checked family bounds and compatibility with typed public failure contracts require resolution before implementation; do not infer an empty set from bare clauses. Until resolved, reject unsupported bare forms rather than erase type obligations. Preserve throw/raise/panic separation and mandatory handling; trap discharges only handled ordinary throws. Prefix suspension coloring and trailing suspension coloring normalize to the same semantic fact. An absent general row can infer internal facts as today, but cannot silently color an uncolored function as suspending. Explicit suspension syntax remains mandatory.

## Annotation form (owner-directed target, 2026-12-13)

`@Effects(Throws, Raises, Suspends, Locks)` is an additional explicit declaration spelling, not a runtime decorator, macro or implicit permission. It attaches to the immediately following callable using existing annotation attachment rules. A nonvoid or void named callable still requires its existing explicit return annotation. For example, within an actor with an appropriate state schema and existing state.write capability declaration:

```atto
@Effects(Throws, Raises, Suspends, Locks)
update() -> void using state.write {
    val result = await fetch_balance();
    self.handle_state(critical-write |s| -> {
        s.balance = result;
    });
}
```

Moving the await into the critical-write callback is a semantic rejection despite the identical annotation. This example is a target, not an executable fixture; the helper's typed failure/suspension contract must be resolved.

The annotation's contextual, case-sensitive atoms map one-to-one to trailing forms: Throws/throws, Raises/raises, Panics/panics, Suspends/suspends (susp), Blocking/blocking, Allocates/allocates, Locks/locks, Spawns/spawns, Sends/sends, Receives/receives, Nondeterministic/nondeterministic, Unsafe/unsafe. These are compiler-recognized annotation entries, not globally reserved tokens or evaluated expressions; no arbitrary function call, string, or unverified alias may manufacture an effect. The initial proposed grammar is a nonempty comma-separated list of these atoms in parentheses; reject unknown, duplicate, empty, malformed entries and trailing commas. Preserve other ordinary annotation grammar. Exact name resolution of compiler-owned @Effects must not permit user annotation shadowing to silently erase its meaning.

Normalize this form, equivalent trailing clauses and existing prefix coloring to the same typed semantic row, callable type, AOT metadata and ABI. Distinct nonoverlapping effects from mixed forms compose; duplicate semantic effect declarations reject (including Suspends plus prefix susp); conflicting structured effect bounds reject. Existing typed @Throws/@Raises/@Panics annotations remain supported. Bare annotation failure atoms have the same pending coarse-family bound semantics as bare trailing clauses; do not discard typed failure information, grant unchecked exceptions, or silently accept unsupported bounds. A separately spelled typed declaration of the same family together with a bare atom is a duplicate under this draft; use the precise form instead. No new parameterized @Effects syntax is ratified here.

The formatter preserves annotation placement, case, body family, and ordering by default. Source annotation and trailing variants require independent positive controls and negative checks for invalid entries, duplicate aliases, contradictory bounds, latent and transitive undeclared suspension, retained guards and mutable loans, and failure-family preservation. No effect permits retaining an ordinary protected guard across await, grants runtime capabilities, or replaces explicit suspension syntax. No compiler or guest execution is claimed.

## Candidate vocabulary and semantic mapping

| Source | Semantic effect / obligation |
|---|---|
| throws / raises / panics | Existing disjoint typed failure upper bounds |
| susp / suspends | Logical task suspension |
| blocking | OS carrier blocking, not merely logical waiting or a _blocking API suffix |
| allocates | Runtime allocation, including arena/pool allocation and hidden boxing |
| locks | Synchronization acquisition/admission, with resource identity and acquisition mode |
| spawns | Existing actor spawn effect; task creation additionally requires a separately reconciled task-effect scope |
| sends / receives | Message admission and receipt, not automatic suspension or receiver-handler effects |
| nondeterministic | Ambient observations or uncontrolled observable interleaving |
| unsafe | Candidate description of unsafe operations; never authorization or replacement for explicit unsafe lexical boundary |

These are contextual candidate source atoms, not globally reserved names. Fine-grained effects (e.g. state.read/state.write, lock identity, projected access paths) remain semantic metadata and existing capability syntax. Coarse atoms do not grant permissions or prove resource bounds. Reconcile structured effects maps and clauses as compatible conjunctive upper bounds; contradictory map/atom contracts reject rather than silently pick one. Do not impose an implicit empty bound on unrelated existing effects without an edition decision.

## Analysis requirements

Effects, capabilities, ownership, lifetimes, contracts, protocols and progress are independent. Resolve typed CFG/MIR, compute conservative transitive summaries through recursion, generics, virtual dispatch, closures, cleanup and latent effects. Unknown is not pure or nonblocking. Source effect bounds are checked against actual inferred behavior; calls use declared callable bounds. No hidden awaits or implicit joins. An ordinary critical guard may not suspend, park a carrier, send, spawn, escape or reenter/nest. A callable can declare both locks and suspends when its acquisitions and suspension points are disjoint; check live guards and loans at each boundary, not the union of effects. Reject mutable loans spanning suspension unless proven outlives, pinned storage/provenance, noninterference, valid synchronization without progress-blocking retention, cancellation and retirement fencing. Last-use NLL includes deferred and exceptional uses. No weakening in serial actors or single-thread runtime. Use native handle_state(critical-write ...) / critical-read rather than inventing a lock statement. Snapshot copies may require version revalidation after await. Ada/Pony/Kotlin/Par inspirations do not change Atto syntax or default concurrent actors/supervisors; Go influence remains channels only.

## Implementation and evidence gates

Parser and formatter: independent equivalent prefix/trailing forms, begin/as bodies, typed failure list comma boundary, nested generic types, mixed contract maps, malformed/unknown/duplicate atoms, unchanged legacy identifiers and body editions. Semantic checker: transitive missing effects, no implicit suspension, callback variance, latent effects, cancellation/cleanup, lock-plus-suspension accepted only when guards are released, live mutable loan rejection with a paired NLL positive, proof-gated exclusive continuation-local loan, pin alone insufficient. Runtime and protocol obligations remain in #732; prove them separately. No backend may silently ignore unsupported effects or claim a parser error passes a semantic negative. Exact source, compiler, artifact and stepful guest evidence required. No compiler code or test execution is supplied by this draft.

## Overlap reconciliation and progress proof obligations

The overlapping [spec PR #733](https://github.com/atto-lang/atto-spec/pull/733) at b77bb31f5d9dd5cc040324907e590228dc3ae7ea is complementary but duplicative on header spelling. Keep this document as the proposed header/annotation contract; retain #732 for ownership and protocol progress. Do not merge competing grammar documents independently without semantic integration. In particular preserve #733's additional obligations: reject statically proven mandatory lock/request/join cycles; distinguish cyclic nonwaiting communication from actual circular waiting; model alternative waits, external progress, mailbox capacity, resource multiplicity, and worker-pool self-dependency. Blocking offload requires explicit bounded admission and cancellation. An immediately-ready await still requires the explicit suspension color; no optimization silently reclassifies a source suspension point. Parallel handlers require disjoint owned data or synchronized state; do not infer actor reentrancy privileges from an effect.

For ordinary exclusive locks with strictly ordered ranks (outside non-nestable sealed actor guards), each task awaiting a lock holds only lower-ranked locks. In a mandatory lock-only wait cycle each next awaited rank must therefore be strictly larger than the previous rank, giving a contradiction upon returning to the first rank. This argument assumes well-founded strict ordering, unique verified identities, correct acquisition/release semantics, no aliases that defeat identity and no other dependency types; it proves absence of lock-only circular waits, not starvation freedom, scheduling fairness, or general actor-protocol liveness. Check waits through callbacks and exceptional cleanup too.

The companion [conformance draft #1955](https://github.com/atto-lang/atto-platform-conformance/pull/1955) contains finite abstract guard/loan/retirement and ranked-lock models with weakened-rule counterexamples. Their bounded results are not compiler proofs. Next refinement obligations: map typed CFG loan liveness and effect summaries to model states, establish runtime linearization and generation fencing, exercise both single and multiple carriers, and add a separate protocol dependency calculus with explicit buffering/fairness assumptions. Record backend support independently and reject unsupported features before artifact production.

## Certificate integration boundary

The merged explicit concurrency target defines the independent wait, ownership and progress obligations. Header annotations cannot manufacture the corresponding evidence. In particular, a finite AND/OR producer fixed point establishes possible completion, not inevitable settlement or scheduler fairness; a strict rank over mandatory dependencies excludes only represented cycles. Preserve the independent certificate/effect checks and the distinction between model, host and compiled guest evidence. The reference model in [formal verification PR #106](https://github.com/atto-lang/atto-formal-verification/pull/106) is non-normative. This document remains a proposed grammar until the coarse failure bounds and contextual body opener are reconciled and real compiler/parser/formatter results exist.
