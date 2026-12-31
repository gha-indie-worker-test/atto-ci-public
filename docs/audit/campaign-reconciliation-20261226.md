# Reconciliation of the 2026-12-25 campaign drafts

Status: **PROPOSED / audit record** (2026-12-26). Audited against `main` at `a4902df` and the draft heads listed in [`contracts/campaign-vocabulary-v1/registry.json`](../../contracts/campaign-vocabulary-v1/registry.json). It covers the 52 campaign pull requests from #1018 to #1074. #1059 (unsafe caller obligations) is separate work and is excluded; #1063, #1065, #1066 and #1068 are tracking issues.

This record accepts no draft, reserves no word and closes nothing. All drafts remain design-only.

Dispositions: **canonical** owns its topic; **extends** must be rewritten as an extension of something already on `main` or of another draft; **fold** should not merge on its own.

## Conflicts found

1. **`incremental` had three descriptions** (#1064, #1070, #1074). #1064 says an ordinary call is a full evaluation and retained state needs an explicit owner; #1074 let actor members reuse results without saying who owned them. Resolution: the word means only "equal to full evaluation, with every read tracked". Retained results belong to an explicit owner, which for actor members is the actor instance. #1074 is updated at `acfa4f9`. #1070 should adopt the same meaning.
2. **State machines have three forms; all three stay.** `main` has actor-level `state machine as` and `define protocol` with `A -> B on event;` edges. #1023 adds `define machine` with `transition A -> B on event;`, which the owner has decided to keep. What is missing is a rule for how they relate. Suggested: `define machine` is a named, reusable machine; `state machine as` is the inline form inside one actor with the same transition and commit rules; `define protocol` describes messages between parties, not internal state.
3. **`assume`.** Design by contract states there is no unchecked `assume`; #1032 lists it as a candidate.
4. **`define capability`.** #1029 uses a body of operation names; the existing proposal uses `define capability X for effect as` with resource, scope, delegable and revocable fields.
5. **`copy!`.** #1067 and #1072 describe `copy!` as producing shared readable views. The copy contract says it constructs a fresh root and may reuse immutable children; sharing the original is `share!`.
6. **Parameter order: no conflict in the drafts.** #1064 and #1067 write `orders: ZSet<Order>`, which is valid. Chapter 01 wrongly told compilers to reject it; #1088 corrects that.
7. **New standard-library roots.** #1064 proposes `std.branch`, `std.delta` and others. Theater v1 fixes only the `std.theatre` layout, so these are not forbidden, but they need one reviewed layout decision.

## Pairs that looked like duplicates and are not

- **#1028 and #1073.** #1028 owns regions and cleanup. #1073 uses regions as one way to reclaim frozen revisions.
- **#1060, #1061 and #1069.** #1060 owns the units and resource views, #1061 owns authority, epochs, storage and failure recovery, and #1069 owns control-plane operations, first deployment and planned migration. There is one ownership authority, in #1061.
- **#1046 and #1069.** #1046 upgrades actors that already exist; #1069 deploys an actor type for the first time.

## Fold

| Draft | Where its content goes | Into |
|---|---|---|
| #1022 | Its words move to the drafts that own the semantics; requires/ensures already exist on main | #1018, #1020, #1021, #1055 |
| #1031 | Nothing would be lost: covered by Theatre transactions and durability profiles on main, plus #1061 for actor ownership | #1061 |
| #1037 | Free-function semantics to #1064, actor-owned results to #1074. Cycle policy, budgets and the build-cache separation are covered or must be preserved | #1064, #1074 |
| #1067 | Already incorporated into #1064 at ed2b6ef per that PR's own audit | #1064 |

A folded draft should be closed only after its remaining requirements are confirmed in the target.

### Leftover check (2026-12-26)

Each requirement was compared with the current text of its target. Drafts not listed for a requirement already cover it.

| Draft | Requirement that would be lost | Should go to |
|---|---|---|
| #1022 | The owner-supplied `define mesh Name as ... end` example and the `over` clause | #1020 |
| #1022 | The spellings `shard!` and `replicate!`, and the rule that `!` alone implies neither mutation nor suspension | #1020 |
| #1022 | A bitwise profile that fixes NaN payloads and fused multiply-add, not only rounding, signed zero and reduction order | #1019 |
| #1022 | A mismatched collective fails in bounded time instead of hanging | #1055 |
| #1022 | A coordinated training checkpoint covers optimizer, RNG, data cursor, step and epoch | No current owner; suggest #1055 |
| #1022 | The candidate form `variant fnc ... equivalent name` | #1018 |
| #1037 | Comment-only edits must not trigger code generation (from its follow-up comment) | `proposals/incremental-compilation-unit-boundaries-v1.md` |
| #1067 | Joining two Z-sets multiplies their weights | #1064 |
| #1067 | Cyclic persistent data needs an explicit ownership strategy, not tracing GC | #1064 |
| #1067 | Journaled effects need separate replay semantics | #1064 |
| #1067 | Tests for duplicates and for a crash during publication, and reuse measured separately from correctness | #1064 |

**#1031 loses nothing.** Its lease, fencing, quorum, unknown-commit, idempotency and publication requirements are in [Theatre transactions v1](../../architecture/theatre-transactions-v1.md), and its consistency models are in the [durability profiles](../../proposals/nonstop-actor-durability-profiles-v1.md). The first version of this audit named only #1061 as its replacement and missed those two documents.

#1022 also asks that `bitwise`, `deterministic`, CUDA, Metal and collective operation names stay ordinary identifiers. The registry now records that.

## Extends

| Draft | What it must extend | Also needs |
|---|---|---|
| #1024 | `define protocol` already exists; keep only what it lacks (duality, delegation, branching) | none |
| #1029 | Capability declarations and secret types already exist on main with different syntax | none |
| #1032 | Extends design-by-contract; unchecked `assume` contradicts it | none |
| #1034 | Already says it extends `define dimension` / `define unit` | none |
| #1038 | Event sourcing already specified on main | none |
| #1040 | Extends the existing layout and wire specs | none |
| #1046 | Upgrades of existing actors; first deployment belongs to #1069 | #1069 |
| #1053 | Extends the owner-approved secret and key types | none |
| #1072 | Field-chunk specialisation of #1073; its `copy!` wording conflicts with the copy contract | #1073 |

## Canonical

| Draft | Owns | Needs first |
|---|---|---|
| #1018 | Reference/variant equivalence semantics | none |
| #1019 | Numeric equivalence and kernel qualification | none |
| #1020 | Device meshes and tensor placement | none |
| #1021 | Differentiation | none |
| #1023 | Standalone state machines (`define machine`, kept by owner decision); must define how it relates to `state machine as` and `define protocol` | none |
| #1025 | Clocks, deadlines and conditional liveness | none |
| #1026 | Workflows and compensation; storage and fencing come from #1061 | #1061 |
| #1027 | Dataflow graphs; retained state from #1074, delta operators from #1064 | #1064, #1074 |
| #1028 | Regions and cleanup. NOT a duplicate of #1073, which uses regions as one reclamation mechanism | none |
| #1030 | Structured task scopes | none |
| #1033 | Algebraic effects | none |
| #1035 | Declarative rules; incremental invalidation from #1064 | #1064 |
| #1036 | Constraint solving outcomes | none |
| #1039 | CRDTs | none |
| #1041 | Parser combinators | none |
| #1042 | Reversible computation | none |
| #1043 | Probabilistic computation | none |
| #1044 | Real-time scheduling | none |
| #1045 | Component composition | none |
| #1047 | Hardware circuits | none |
| #1048 | Optimization models and certificates; builds on #1036 | #1036 |
| #1049 | Distributed solving; leases and epochs from #1061 | #1061 |
| #1050 | Scientific numeric types; equivalence rules from #1019 | #1019 |
| #1051 | Simulation and scheduling | none |
| #1052 | Compiler assurance; source-level contracts stay in #1032 | #1032 |
| #1054 | Quantum resources | none |
| #1055 | Collectives; meshes from #1020 | #1020 |
| #1056 | Checked generics | none |
| #1057 | Foreign ABI | none |
| #1058 | Language evolution | none |
| #1060 | Fleet units, resource views, location transparency | none |
| #1061 | Ownership authority, leases, epochs, storage profiles, failure recovery | none |
| #1062 | Editor, tool and agent semantics | none |
| #1064 | `incremental fnc`, delta operators, control planes, branching | none |
| #1069 | First deployment, control-plane operations, planned migration; authority from #1061 | #1060, #1061 |
| #1070 | `query fnc`; incremental part from #1064 | #1064 |
| #1071 | Inverted struct layouts | none |
| #1073 | Deep immutability and versioned actor state | none |
| #1074 | Actor-owned incremental results; meaning of `incremental` from #1064 | #1064, #1073 |

## Vocabulary

44 words and `!` forms appear in the drafts. The registry gives the owner, evidence and recommendation for each.

| Result | Words |
|---|---|
| Already on main | `requires`, `ensures`, `invariant`, `protocol`, `initial`, `state`, `dimension`, `unit` |
| Contradicts main | `capability`, `assume` |
| New, needs grammar review | `machine`, `transition`, `incremental`, `query`, `reference`, `variant`, `equivalent`, `mesh`, `shard!`, `replicate!`, `differentiate`, `forward`, `backward`, `wrt`, `eventually`, `workflow`, `step`, `graph`, `region`, `taskgroup`, `prove`, `bounded`, `terminates`, `problem`, `decision` |
| Better as a library | `collective`, `recompute`, `within`, `until`, `transaction`, `lease`, `quorum`, `saga`, `solve!` |

None collides with the documented reserved words. Separately, `gpu`, `quantum`, `contract` and `over` are already reserved in chapter 16, so drafts cannot use them as ordinary names.

## Decisions needed from the owner

1. **`persistent` or `durable`? DECIDED 2026-12-26: `durable` is runtime-managed storage; `persistent` is developer-supplied hooks.** Applied in #1085, which also adds the missing `durable` modifier to the grammar.
2. **State machines. DECIDED 2026-12-26: keep `define machine`.** #1023 still has to specify how the three forms relate.
3. **`shard!` ownership. DECIDED 2026-12-26: `shard! x over mesh` consumes `x`.** Using `x` afterwards is a use-after-move error. `shard! copy!! x over mesh` keeps the original. #1020 should state this, and what happens to `x` if sharding fails. Ownership for `replicate!` is still open.
4. **Closing the folded drafts** #1022, #1031, #1037 and #1067. #1031 can close now. The others should wait until the leftovers above are added to their targets.
5. **Parameter order. DECIDED 2026-12-26: `Type name` and `name: Type` are both accepted.** Named arguments likewise accept both `x: y` and `x = y`. Applied in #1088.

## Limits

The drafts were read and compared by hand. Only the quoted `main` passages, reserved-word collisions and the consistency of this record with the registry are machine-checked, by [`tests/campaign-vocabulary-contract.test.mjs`](../../tests/campaign-vocabulary-contract.test.mjs), which no CI workflow runs yet. Pull requests older than #1018 and other repositories were not audited, apart from references inside these drafts.
