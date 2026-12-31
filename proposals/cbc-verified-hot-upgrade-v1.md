# CBC21 — Verified hot upgrade v1 (candidate)

Status: DRAFT / PROPOSED. No grammar ratification, compiler support or backend claim. This proposal adds the stable initiative ID **CBC21** to [RFC #631](https://github.com/atto-lang/atto-spec/pull/631) (`proposals/correct-by-construction-agent-native-v1.md`). It does not supersede any existing contract. It assembles static obligations around the upgrade contracts that already exist:

| Existing authority | What it owns | What CBC21 adds |
|---|---|---|
| [spec/27 §3](../spec/27-actor-heaps-stacks-and-hot-upgrade.md) (normative) | drain, copy-then-switch heap migration, atomic publication, mail across an upgrade | the compiler obligations that make §3.3–3.4 refusals static where they are decidable |
| [#662](https://github.com/atto-lang/atto-spec/pull/662) deployment API | operation identity, receipts, `RollbackUnavailable` (§5) | nothing; CBC21 reuses its lifecycle and vocabulary |
| [#660](isolated-untrusted-hot-upgrade-v1.md) | containment, trusted control, provenance for isolated/untrusted actors | effect and capability non-widening checks (HU-E) |
| [#663](../formal/upgrade-mailbox-seam-v1.md), [#664](../formal/actor-canary-sticky-drain-v1.md) | queued DATA disposition, supervisor seam, sticky canary drain | protocol-compatibility checks for live sessions (HU-P) |
| [cbc-typestate-linear-v1](cbc-typestate-linear-v1.md) TX-01..06 | linear discharge on every exit | applied to the authoritative actor state across the upgrade seam (HU-L) |
| [durable-typed-protocols-v1](../language/durable-typed-protocols-v1.md) DP04–DP06 | version edges, pure migration, no assumed downgrades | totality of `migrate` over state descriptors (HU-M) |
| Open [#665](https://github.com/atto-lang/atto-spec/pull/665) Par-inspired sessions | `define protocol … sends/receives … as`, duality, endpoint conservation | treats the upgrade itself, and live client sessions, as instances of that discipline |

## Inspiration from Par, and its limits

[Par](https://par.run/book/) is built on classical linear logic read as session types. Its documentation claims "no deadlocks" through a tree-shaped communication structure, linear values that "cannot be discarded" and must be "consumed according to their type", and explicit duality (`dual either {…}` = `choice {…}`). CBC21 borrows three ideas:

1. **The authoritative state is linear.** The upgrade consumes it exactly once and yields exactly one successor or returns it unchanged. It can never be duplicated, never be lost, and never both.
2. **The upgrade is a protocol with dual endpoints.** The deployer holds one end and the actor incarnation the other. The incarnation's choice is a Par-style `choice`: *publish* or *abort-before-publish*. Each branch has exactly one continuation.
3. **Compatibility is duality preservation.** A client that holds a live session endpoint against generation N must still hold a well-typed dual against generation N+1, or the upgrade must settle that session explicitly.

What CBC21 does **not** borrow: Par's deadlock-freedom argument depends on linear channels forming a tree. Actor mailboxes are shared, and supervision graphs are not trees, so CBC21 claims linear state conservation and protocol conformance only. Consistent with CBC16, it makes no deadlock-freedom or liveness claim beyond stated fairness and bounds.

## Commit point (normative reading of existing text)

**Commit is the per-actor publication of spec/27 §3.3 item 17**: one atomic switch installs the new code generation, the new heap and the new epoch. Consequently:

- **Before publication**, every refusal (decline, overrun, drain deadline, budget) returns the old state *linearly and untouched*, and scrubs the staged heap (§3.3 item 18). This is the *abort* branch.
- **After publication**, generation N's state is consumed. A downgrade is a fresh upgrade N+1 → N. It requires a declared reverse migrator or a compatible schema, otherwise it fails with `RollbackUnavailable` (#662 §5). Retaining old code or state is not proof that downgrading is safe.
- A canary is a population-level concern (#664). For an actor whose schema changes, a canary that expects to return canaried actors to N must declare a reverse migrator. Without one, the only choices are promote-all or abort-before-first-turn. CBC21 does **not** require an actor to retain its old heap across a whole canary; that would be a spec change to chapter 27 and #662, requiring owner review.

The memory overlap is therefore bounded to the copy-then-switch window: old heap + new heap ≤ the actor's heap budget (CBC05). It is refused *before the old heap is touched* when unavailable.

## Illustrative surface (non-normative)

The syntax below uses #665's candidate header and is illustrative only. #665 still treats branching replies as a review decision.

```atto
define protocol ActorUpgrade
    sends Stage, Publish, Abort
    receives Staged, Refused, Published, Aborted
as
    initial Running
    state Running as
        on Stage -> Staging replies Staged
    end
    state Staging as
        on Publish -> Upgraded replies Published
        on Abort -> Running replies Aborted
    end
    state Upgraded as
        terminal
    end
end
```

A migration is a pure, total, bounded function from the old state descriptor to the new one. It consumes its argument:

```atto
upgrade Counter from v1 to v2
    migrate(old: own CounterV1) -> CounterV2
        requires invariant_v1(old)
        ensures invariant_v2(result)
    as
        CounterV2(
            count = old.count,          // moved
            limit = 100,                // new field: explicit default
        )
        drop old.scratch                // removed field: explicit disposition
    end
    reverse none                        // post-publication downgrade -> RollbackUnavailable
end
```

`upgrade … from … to`, `migrate`, `reverse` and `drop` are placeholders pending grammar review. They are not admitted syntax.

## Obligations

### HU-L — linear authoritative state

- **HU-L1** Exactly one authoritative state exists at every point of the upgrade: before publication it is the old heap, after publication the new heap.
- **HU-L2** `migrate` consumes `own Old` exactly once. Every exit path either yields `New` (continuing to publication) or returns authority over the old state unchanged (abort). TX-05/TX-06 apply on normal, error, panic and cancellation exits.
- **HU-L3** Abort before publication leaves the old heap bit-identical, keeps generation N installed and scrubs the staged heap.
- **HU-L4** No path from a published state reinstalls generation N except a fresh upgrade with a reverse migrator.
- **HU-L5** No borrow, loan, continuation or carrier frame crosses the seam. Stacks drain on generation N (§3.2) and are never migrated.

### HU-M — total migration over descriptors

- **HU-M1** Every field of `New` has exactly one source: a moved or converted old field, or an explicit default.
- **HU-M2** Every field of `Old` is moved, converted or explicitly dropped. A linear resource field (TX) must be moved into `New` or discharged by an authorized cleanup. It may never be implicitly discarded.
- **HU-M3** The guest `migrate` performs no I/O, has no `await`, does not allocate outside the staged heap, and is bounded by the declared budget (§3.3 item 16, CBC03, CBC05). This restricts guest code only. The runtime's own scrubbed staging buffers (for example the two in llvm #2146) are runtime-internal and are accounted for separately.
- **HU-M4** Identical schemas need no `migrate` (§3.3 item 15). Differing schemas without one are a compile-time error, not a runtime layout refusal.
- **HU-M5** Contracts compose across the upgrade. `migrate` discharges `invariant_N(old) ⇒ invariant_N+1(result)` as a CBC06 verification condition. UNKNOWN or timeout cannot admit a strict-verified upgrade.

### HU-P — protocol and session compatibility

- **HU-P1** Every message type accepted by generation N for which the upgrade declares no conversion is either unchanged or rejected to its sender as a typed failure (§3.4). It is never dropped and never delivered against the wrong type.
- **HU-P2** Every live session endpoint held by a client against N must, after publication, still be dual to N+1. This requires a declared state map from N's protocol graph to N+1's that is a simulation: each message accepted at state *s* is accepted at *map(s)* with a compatible reply type and cardinality. Otherwise the upgrade either waits (within the drain deadline) for the session to reach a terminal state, or settles it with the generation-fenced failure of CBC16/#665 P3. The handle is never silently reinterpreted.
- **HU-P3** Pending correlated replies stay generation-bound and single-use. A reply minted by N cannot settle a request committed under N+1.

### HU-E — effects, capabilities, proofs

- **HU-E1** The effect row of N+1's handlers must be a subset of the row admitted for N. Widening requires an explicit admission by the trusted deployer capability (#660). This includes allocation, I/O, suspension and nondeterminism.
- **HU-E2** Capability or permission widening for isolated/untrusted actors follows #660 containment. CBC21 adds no new authority.
- **HU-E3** Proof evidence (CBC09/CBC14) is keyed by code generation and artifact digest. Publication invalidates all generation-N certificates for that actor. Cached UNKNOWN never becomes PROVEN across a generation.

### HU-R — runtime refusals remain defense in depth

The static checks above do not remove runtime checks. The heap-side runtime refusals in [llvm #2146](https://github.com/atto-lang/atto-source.llvm/pull/2146) (`atto_actor_heap_migrate_v1`) remain RUNTIME_ENFORCED:

| Runtime refusal | Meaning | Static counterpart |
|---|---|---|
| `BUSY` | a turn, loan or carrier is still live | HU-L5 (no borrow across the seam); the drain itself stays dynamic |
| `SHAPE` | layout mismatch, or a live non-field temporary | HU-M1/M4 (missing or incomplete `migrate` rejected at compile time) |
| `DECLINED` | the migrator returned failure; authority returned, old heap intact | HU-L2/L3 |
| `NO_MEMORY` | staging allocation failed, or (since llvm #2254) the declared staging budget would be exceeded; refused before any allocation or old-heap access | CBC05 budget declaration; RUNTIME_ENFORCED on the native heap (HU14) |
| `RETIRED` / `IDENTITY` | stale handle | CBC16 generation fencing |

**Refinement status (updated 2026-12-13).**
- **Budget, HU14 / model op3 and defect d1: RUNTIME_ENFORCED on the native (LLVM) heap only.** [llvm #2254](https://github.com/atto-lang/atto-source.llvm/pull/2254) (merge `1ea57709`) adds `atto_actor_heap_migrate_budgeted_v1(..., budget_bytes, out)`. Over budget returns `NO_MEMORY` before any allocation or old-heap access, and `atto_actor_heap_migrate_staged_bytes_v1()` reports the staged size. The golden case `migrate.over_budget` sets the budget one byte short: the call is refused and the transform does not run. Mirror gate [cprev/atto-ci run 49060797376](https://github.com/cprev/atto-ci/actions/runs/49060797376) ran 8 steps: gcc/clang -O1/-O2 with ASan/UBSan, TSan and z3, plus a byte-identical i686 golden. The Java, Rust and other backends remain NOT_EXECUTED for HU14. The model abstracts the runtime budget as `so + n <= b`. `budget_bytes` bounds the staged heap and the runtime's two scrubbed staging buffers, and guest `migrate` allocates nothing (HU-M3). `atto_actor_heap_migrate_staged_bytes_v1()` = `heap_bytes(new_capacity)` + `old_capacity × 8` (old-values buffer) + `new_field_count × 8` (new-values buffer). Rust records `migrate.over_budget` as a static exclusion (HU16): its arenas are inline and have no runtime staging. *(Superseded: as of the #2146 review on 2026-12-12, no declared budget existed and HU14 was not refined.)*
- Migration overrun detection (ch27 §3.3 item 18) currently exists only as a static bound (HU-M3). No runtime deadline enforcement is claimed.

## Acceptance targets

Every negative fixture must parse, include a paired positive, exercise the named obligation (not merely fail to parse) and emit no guest artifact.

- **HU01** Identical-schema upgrade needs no `migrate`; publication keeps the heap. (positive)
- **HU02** Schema change without `migrate` is rejected at compile time. (negative)
- **HU03** A new field without a source or default is rejected. (negative)
- **HU04** An old linear resource field neither moved nor discharged is rejected. (negative)
- **HU05** A `migrate` that reads `old` after moving it, or that returns `old` while also yielding `New`, is rejected. (negative)
- **HU06** A `migrate` with I/O, `await` or unbounded allocation is rejected. (negative)
- **HU07** A `migrate` with a failure path returns the old state; the runtime receipt shows the old heap digest unchanged. (positive)
- **HU08** A post-publication downgrade without a reverse migrator yields `RollbackUnavailable`; with one, it runs as a fresh upgrade. (positive and negative)
- **HU09** A queued message whose type changed without a conversion is rejected to its sender with a typed failure, not dropped. (negative)
- **HU10** A live session whose state graph has no simulation map into N+1 is settled with a generation-fenced failure or waited out; a valid map is accepted. (positive and negative)
- **HU11** A stale N reply cannot settle an N+1 request. (negative)
- **HU12** A silently widened effect row (for example a new I/O effect) is rejected without deployer admission. (negative)
- **HU13** A generation-N proof certificate is not accepted for N+1. (negative)
- **HU14** An upgrade whose staged heap would exceed the budget is refused before the old heap is touched. (negative)
- **HU15** A schema-changing canary without a reverse migrator cannot plan "return canaries to N"; the plan is rejected as promote-all or abort-before-first-turn. (negative)
- **HU16** Cross-backend: for the same pinned source, each of Java, Rust and LLVM produces either the same upgrade outcome and receipts, or a static exclusion with a recorded reason (for example, a case that is a compile error on Rust). Silent divergence fails (CBC19). (positive)

## Executable reference (abstract, SMT)

[`formal/cbc21-upgrade-publication-v1.smt2`](../formal/cbc21-upgrade-publication-v1.smt2) models one actor incarnation upgrading N → N+1 with eight operations: start invocation, finish invocation, freeze, begin-migrate, abort-before-publish, publish, retire old heap, and next upgrade. Its inductive invariant covers:

- linear authority (`oa + na = 1`);
- authority backed by a live heap;
- the copy-then-switch budget;
- no mixed generations;
- ingress frozen across the seam;
- staged-heap existence.

Five deliberately defective transitions must each produce a counterexample: duplicated authority at publish, unchecked budget, migrate without drain, post-publication rollback without a reverse migrator, and an abort that loses the old state.

Local result, libz3 5.5.0, source Git blob `591fdae00d9345ba1e2dc917a7ea733ddbf1c894`, SHA-256 `85af489586a8356458c53eb45388ab758117b9509a2b989044a19949a3b0453a`:

- **13 UNSAT:** the initial state, eight preservation obligations, abort-returns-old, no direct post-publication rollback, and two refusal controls (BUSY, NO_MEMORY).
- **13 SAT:** eight feasibility controls and five defect witnesses.

The first induction attempt found a SAT counterexample at *publish*: a staged phase with no new heap. Adding invariant I9 made the invariant inductive. This was a repair to the model's invariant, not evidence of a runtime bug.

Status: **BOUNDED_VERIFIED** only for this abstract model within its stated assumptions: atomic actions, one upgrade at a time, mathematical integers, authentic generation metadata. Not modelled: queued-mail conversion, canary routing, machine arithmetic, fairness, and refinement to any backend. All compiler and guest gates are **NOT_EXECUTED**. Hosted replay is pending (`.github/workflows/cbc21-upgrade-publication-v1.yml`).

## Engineering sequence

1. Owner review of the commit-point reading and of whether HU-P2 session simulation belongs in v1 or v2.
2. Reconcile with #665 (header and branching syntax), chapter 27 §3.3 and #662. Choose the `upgrade`/`migrate`/`reverse` spelling.
3. Write the conformance fixtures HU01–HU16 in `atto-platform-conformance` (paired positives and negatives, no `.py`).
4. Add the typed HIR/MIR obligations: descriptor diff, `migrate` totality, linear discharge, effect-row subset.
5. Build a guest slice on Java, Rust and LLVM against the existing runtime refusals (#2146, #2145).
6. Collect exact-head stepful CI receipts.
