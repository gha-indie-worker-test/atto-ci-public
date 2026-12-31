# Heterogeneous actor batching, placement and migration — candidate v1

Status: proposal only; no syntax change, device execution, or performance claim. Extend the existing GPU actor v0 population contract and common-source typed HIR, not replace them. Preserve existing CPU/GPU task, scheduler domain and ownership contracts.

## Phase 1 — CPU-hosted operations
Ordinary actors remain CPU-first. GPU kernel effects must be compiler-resolved; unverified host effects, direct mailbox sends, host handles, unbounded allocation, and suspension inside critical regions are rejected. Host runtime retains supervision, mailbox admission and asynchronous completion. A GPU task Future failure is not actor incarnation failure. No driver wait on an actor carrier or CONTROL coordinator.

## Phase 2 — compatible-turn batching
Eligible independent actor turns can be grouped by trusted compiler kernel identity/version, ABI and layout, numerical mode, provider/device/queue generation and isolation domain. No grouping across tenants or incompatible code versions. Per-actor mailbox sequence and exclusive writer remain authoritative. A bounded candidate batch is a recommendation, not a launch capability. Runtime revalidates actual capacity, allocation generations, ownership loans and deadlines before dispatch. Never acquire an actor's sealed-state lock across a device wait. Stage state and bounded typed outbox; publish at most once only after authentic terminal success, matching actor generation, and ordered commit. Do not retry an ambiguous enqueue or release loans before provider-attested quiescence.

## Placement
Explicit GPU requirements fail closed when unavailable. AUTO/CPU fallback requires an explicit compatible CPU implementation and policy permission, chosen before submission; never silently replay an ambiguous or active GPU operation on CPU. Costs include queue delay, launch, copy, computation and locality, with bounded arithmetic and unknown estimates ineligible. Batches have a maximum count, byte budget and wait budget; oldest eligible heads must eventually be considered under sustained arrivals, subject to capacity and provider progress. CPU work and supervision must remain independently schedulable. GPU lanes need not execute simultaneously and are not physical actors.

## Phase 3 — residency and migration
GPU-resident populations preserve independent identities and sealed slots. Migration/hot-load requires admission freeze, quiescence, bounded typed snapshot, verified destination capacity and atomic generation transition. No stale results, no dual writable copies. Device loss is a cohort fault; use supervisor CONTROL, never fabricated success or implicit state restoration. No implicit GPU-resident state or cross-device pointer transfer.

## Acceptance sequence
1. Reconcile existing Java #1435, #1417 and #737 and LLVM #753 provider chain with merged LLVM #822 before expanding implementation. Preserve all deny gates.
2. Compile a real guest integer state transition and explicit GPU task with an independently computed CPU oracle. Separate strict physical GPU, host model, frontend and unsupported-target evidence.
3. Exercise branch-heavy integer state machines, bitset filtering, checked overflow and typed reductions, not only matrix arithmetic. Test mixed handlers, sparse batches, 1/2/1024 actors, saturation, fairness and device loss.
4. Run cancellation, stale generation, duplicate completion, hot-load, unsupported effects and no-fallback negative tests. Verify nonterminal task failure and CONTROL progress.
5. Inventory all atto-source.* targets; record per-target parser, MIR/effects, runtime, guest and hardware evidence. Unsupported physical devices must produce deterministic diagnostics, not simulated success.
6. Only after steps 1–5, benchmark throughput and p50/p99 latency vs independent CPU and SIMD implementations including transfers, compilation, batching wait and warm/cold starts.

Related: atto-platform-conformance#476, atto-common-source#107, atto-source.llvm#822/#753, atto-source.java#1435/#2318. These are existing work, not superseded. Draft until normative review and execution gates are satisfied.

## Integration status and non-goals (2026-12-06)

The common execution contract has progressed across Rust, JS, Cranelift, LLVM and .NET, but the demonstrated work is primarily fail-closed admission, host-provider tests and CPU reference validation. The merged PRs do not imply that these backends can yet lower and run Atto GPU actor guests.

A candidate is eligible for a production launch only after the compiler has proven:
- a closed typed kernel/effect signature and a provider-supported operation set;
- bounded ownership transfer for every captured buffer, with no host alias mutation while a device loan is live;
- explicit device, queue and provider generation identity;
- bounded scratch/output allocation and checked arithmetic;
- a nonparking completion path with a trusted terminal fence;
- a supervisor-visible terminal failure that is distinct from actor-incarnation failure.

The runtime then revalidates capacities and generations at admission. A planner's compatible-batch result is advisory and never grants launch authority. A physical-device test must identify the device/driver/provider and must not count a fake provider, CPU OpenCL, mock event or unsupported-device exit as GPU execution.

## Minimum next implementation milestone

1. Lower one scalar integer state transition from real Atto source through typed MIR and the backend's native GPU provider.
2. Execute the same fixture on CPU and physical GPU; compare result, overflow behavior and side effects against an independent oracle.
3. Exercise two actors concurrently, then 1,024, with distinct sealed state and mailbox sequence numbers.
4. Inject cancellation, stale generation, duplicate terminal event, device loss and ambiguous enqueue; assert no state publication or resource release before quiescence.
5. Publish a reproducible run receipt with immutable source/kernel/provider/device identity and exact commands.

Until this milestone passes, report support as admission-only, host-model-only or unsupported, never as GPU actor execution.
