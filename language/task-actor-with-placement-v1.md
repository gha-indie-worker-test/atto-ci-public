# Task and actor scheduling `with` clause v1

Status: TARGET proposal, not implemented guest support. Refines [actor scheduling policy](actor-scheduling-policy-v1.md), [typed tasks](typed-task-payload-sync-v1.md), [TaskFuture control](task-future-control-v1.md), [actor creation effects](actor-spawns-effect-v1.md) and [copy-update](with-copy-update-v1.md). Existing actor scheduler domains and ownership are authoritative. This is not a new pool model.

## Surface

```atto
let TaskFuture<int> t = task<int> with {
    affinity: Affinity.Unbound,
    telemetry: true
} {
    return 42;
};

let a = spawn MyActor() with {
    affinity: Affinity.PreferWorker(2),
    telemetry: true
};
```

Proposed grammar (contextual only at the task/spawn production):
```ebnf
scheduled_task = "task", [ "<", type_ref, ">" ], [ scheduling_clause ], task_body ;
scheduled_spawn = "spawn", actor_constructor, [ scheduling_clause ] ;
scheduling_clause = "with", ( scheduling_fields | policy_primary ) ;
scheduling_fields = "{", [ field, { ",", field }, [ "," ] ], "}" ;
field = IDENT, ":", expression ;
policy_primary = IDENT | "(", expression, ")" ;
```
Use a closed, typed TaskSchedulingOptions or ActorSchedulingOptions value for policy_primary; no arbitrary map, dynamic keys, spread or implicit structural coercion from an unknown shape. Record-like field syntax is contextual and does not invoke the immutable copy-update operator. The task body is a separate mandatory brace block. The existing actor scheduling proposal's `with schedule(...)` spelling remains a compatibility candidate, not a second policy or a claim of implementation. Parse it only with an explicitly verified grammar/lowering; otherwise reject. Parenthesize complex policy expressions. No scheduling clause on `sync task`: inline scopes do not spawn or acquire a new placement. `do task` and `await task` retain their existing discard/join semantics.

An exactly empty `with {}` field clause requests no override and evaluates no expressions; it may normalize to the existing no-clause form, preserving all default policies, payload/effect/ownership checks and ordinary admission. The task body remains mandatory and distinct. This does not permit an empty clause on `sync task`, accept malformed fields, or discard any nonempty or named policy. Existing grouped spawn sections remain governed by their separate contract.

Evaluation: constructor argument expressions and then scheduling fields evaluate once, left to right, in the caller, before child admission or actor constructor execution. For tasks, evaluate the policy before child admission, not inside the child. Ownership/effect checks apply to arguments, policy and captures. Reject unknown/duplicate/inapplicable fields and invalid types before code generation. Runtime denial cleans up staged owned values exactly once and publishes no live child, result handle or partial reservation; effects already executed in caller expressions are not rolled back. Unsupported strict policies reject; never silently downgrade.

## Typed policies and defaults

v1 fields: affinity (closed enum), telemetry (bool), actor-only max_parallelism (existing Fixed(n) or PoolSize). Named scheduler selection, priority, deadline, timeout, CPU/memory budgets, stack size, mailbox/backpressure, supervisor, NUMA and cancellation options remain separately gated; do not accept and ignore them. Actor declaration defaults and ceilings remain in force: sticky is the existing soft actor default, task placement follows its existing scope's scheduler, neither is a permanent thread assignment. Unbound explicitly removes the home preference. PreferWorker/PreferCpu are advisory only, with bounded fairness and same-domain fallback; unsupported requested policies report unsupported, not false success. Existing sticky maps to PreferHome, pinned maps to a fenced home-worker policy (replacement allowed after retirement), dedicated maps to an authorized reserved carrier. A dedicated carrier is not a dedicated CPU and does not bypass global budgets. Strict PinWorker(id) differs from replaceable home-worker pinning: no substitute worker without explicit new policy. Strict PinThread and PinCpu/CpuSet require host authorization, capability evidence and verified enforcement; no implicit binding syscall, no portability guarantee. Worker targets use generation-scoped authorized identities; integers in examples denote requested logical slots, not authority. CPU indices are logical processors, not physical cores. Strict pinning to one worker/thread/CPU is limited to one simultaneous physical actor segment in this initial profile; reject incompatible parallelism. Host failure or topology change must stop further strict admission, fence prior physical execution and report explicit denial/termination or queue only under a bounded documented policy. No fallback across domains. Actor-owned tasks inherit applicable host/domain constraints and actor-wide physical caps; no child escape via options. Preserve serial actor one-live-receive and one-running-carrier ceiling; ordinary actors may have multiple independently admitted execution contexts.

## Futures and observational metadata

TaskFuture<T> already exists as an affine sealed capability target. Do not implement general subclassing, public construction, cloning or reverse casts from Future<T>. Its ownership-consuming Future projection and single-result receipt splitting remain unchanged. Preserve ActorFuture<T> in its existing typed actor-reply/lifecycle profile; a spawn handle and an actor reply future are not automatically equivalent. The proposed spawn principal ActorFuture<T> requires separately typed spawn result/termination semantics and a compatibility audit of ActorRef/ActorHandle users; do not silently reinterpret existing spawn results or existing reply futures as termination. An explicit actor handle may expose the same placement observations. An observation never consumes or creates a result receipt, joins, cancels, grants scheduling authority, or exposes mutable worker/Thread objects.

Proposed snake_case methods on authorized task and actor handles: scheduling_snapshot(), logical_id() (opaque, scoped diagnostic identity), last_worker_id(), last_thread_id(), last_cpu_id(). Inside a task/actor, a scoped current execution context exposes worker_id(), thread_id(), cpu_id(). OS thread ID is distinct from managed/virtual thread and scheduler worker identity. CPU ID is a sampled logical processor; physical topology requires separate host capability. Option values indicate unavailable/no sample. Unsupported platforms must not invent IDs or treat worker ID as thread or CPU ID.

A snapshot is a consistent bounded observation of one authenticated incarnation, not a promise about where it is executing now. Task: at most one active execution segment; no active placement when queued, suspended or physically retired. Actor: potentially several active execution contexts; no single current worker/thread/CPU scalar for a concurrent actor. Return active count and a bounded, explicitly truncated set of context-tagged samples, never an unbounded history. Last sample is labeled historical with context, monotonic observation sequence and sampling time where supported; do not conflate historical and active observations. Terminal logical result and physical retirement remain distinct; cleanup can execute after settlement. Publish coherent placement metadata with lease admission/release, generation fencing and appropriate memory ordering; observation must not acquire a guest execution lease. Migration counters count observed changes for the same execution context, not differences between parallel actor contexts; saturate or explicitly report unavailable rather than wrap. No mandatory per-turn heap allocation or global history. Optional telemetry can suppress history, never waive admission checks. Limit snapshot size and cost; restrict cross-tenant/host topology visibility to authenticated policy, with redaction/unavailable where appropriate.

## Lowering and rollout

Typed IR carries options into existing TaskSpawn/ActorSpawn admission, with explicit policy validation, scope/actor cap and authority checks before publishing a child. The AOT runtime owns placement, leases, worker generations and cleanup. No new interpreter/JIT, guest access to host thread handles or implicit GC requirement. Constant options lower as typed metadata; dynamic options validated before admission. Start with default/Unbound and observation of logical worker identity, then soft preference, then host-specific strict policies. Every backend either implements the declared profile or rejects before emitting runnable artifacts.

Required positives/negatives: task and spawn clauses; inferred/explicit payloads; legacy no-clause and Future projection; typed policy reuse; constructor/option order and failure cleanup; record copy-update ambiguity; sync task rejection; duplicate/unknown/actor-only fields; unsupported affinity; single-threaded ceiling; strict pin loss and stale generation; task resume migration; concurrent actor multi-placement; serial actor cap across receives/methods/tasks; queued/suspended/terminal snapshots; absent CPU/thread observation; saturated counters; foreign observation denial; cancellation and physical cleanup. Real compiled guest traces must verify actual OS placement where claimed. The companion finite model covers a narrow admission/snapshot property only, not parser, runtime memory ordering, fairness, OS affinity or guest support.

Backends Java, Rust, LLVM, .NET, Cranelift, Wasm, JS, Forge and Wasmtime: NOT_EXECUTED for this feature. Exact-head stepful material CI and independent review required; no cross-org export authorized by this proposal.

## Shared compiler qualification matrix

Each backend must exercise the same feature stages independently: S0 legacy/no-clause compatibility; S1 contextual parsing and formatter round trip; S2 closed option typing and rejected invalid combinations; S3 source-to-AOT admission and result projection; S4 observed migration/lease lifecycle; S5 supported strict placement and native observation. Record a separate result for each stage; a rejection-only backend is not an implementing backend. A successful S0 or host-reference run cannot promote S1–S5. Test vectors are proposed in [task-actor-placement-v1.json](../conformance/task-actor-placement-v1.json). The Node test suite imports both bounded placement models; neither models the actual backend memory model or OS binding.
