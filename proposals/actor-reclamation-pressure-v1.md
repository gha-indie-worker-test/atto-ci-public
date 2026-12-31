# Actor heap pressure and retirement refinement

**Exploratory follow-up to #721; not a normative change.** Keep deterministic ownership, scratch regions, pools, RC and tracing as competing candidates. Any experimental tracing executes only on the actor's carrier under exclusive execution authority.

## Executed bounded model

Run `node research/actor-reclamation-pressure-model-v1.mjs`. Node 22.16.0 locally executed the exact Git blob `618b0a1f2bb0311a32c310be38ddae42992bca40` (connector-returned formatting reproduced locally before retesting). 19,194 reachable states and 151,079 transitions passed, including 224 rejected quota admissions, 4,557 logical sweeps, 720 physical releases and 15,693 mark-abort transitions. These are transition counts, not workload rates.

Three negative controls detected:
- omitted suspended root: allocate, suspend, drop ordinary root, start mark;
- premature sweep: allocate twice, store edge, drop root, start mark, sweep without scanning;
- premature quota refund: allocate, drop root, start mark, logical sweep.

## Safety argument and limits

The abstraction has two allocation slots, at most two incarnations per slot, allocation weights one or two units, total quota three units, ordinary and suspended/pin root bitmaps, and one incremental mark phase at a time. The independent DFS oracle checks reachability before logical sweep. The charge is the sum of weights for live and logically retired slots, not merely reachable objects. Allocation fits the remaining quota before publication; abort changes neither live storage nor charge; logical sweep moves dead slots to the retired set without refund; physical release removes exactly that slot's weight. Thus quota conservation holds inductively under the stated transition semantics. Marking uses root publication and insertion barriers; the logical sweep must be atomic under exclusive authority. Retired slots are not reused before physical release. Exhausted identities are not wrapped.

The implementation is an exhaustive finite-state model, not a proof of the implementation or an unbounded theorem. It assumes valid typed edges, synchronous atomic transitions, no hidden external references and reliable release. It represents pins/suspended roots as a single bit per slot; it does not model multiple holders, actual generation-bearing reference validation, asynchronous release receipts, actor migration, memory ordering, metadata quota, scrub cost or release failure. The next model should compose those with the earlier sweep-ticket model; do not claim that separate passing models establish the composition automatically. No allocation or collector timing measurements, native production tests, or compiled guest executions were made in this follow-up.

## Cross-backend qualification targets (NOT_EXECUTED)

For LLVM, Forge, Cranelift, Rust, Wasm, Java and .NET, independently verify: suspended roots remain live; failed marking preserves live state and quota; logical retirement alone never refunds charged physical storage; admission rejects atomically at quota; released slots cannot revive stale references. For managed hosts distinguish host allocations/GC from guest payload. JS, embedded and HDL require separately negotiated applicable profiles or explicit unsupported status. Do not enable tracing or change existing zero-GC admission on any target.

Next experiment: compare segregated fixed-size pools with compiler-inferred scratch regions and existing RC/bitmap baselines, using preregistered workload and acceptance criteria. No strategy wins by assumption.


## Deterministic fixed-pool baseline (2026-12-13)

The [C++20 fixed-size pool smoke test](../research/actor-reclamation-pool-v1.cpp) is an alternative to tracing and RC, with explicit release, a preallocated LIFO free list, generation checks, and zero fill on release. Two pool sizes (32 and 128 payload bytes, 65 slots each) each execute 1,000 turns of 64 transient allocations plus 1,000 reuse probes. The persistent object survives all turns. The test checks capacity rejection, stale-generation read/write rejection, repeated release rejection, zeroed reused storage, cross-pool handle rejection for distinct live pool objects, and balanced live/free counts.

Exact final blob `e39faffc15545f3f80f5b305a0d03a4faeeac097` was compiled and executed locally with g++ and clang++ at O1/O2, `-std=c++20 -Wall -Wextra -Werror -fsanitize=address,undefined -fno-omit-frame-pointer -no-pie`, ASAN leak detection and UBSAN halt enabled. All four final runs passed both size classes (eight size/configuration executions, 512,000 transient allocations and 8,000 reuse probes in total, excluding persistent and peer objects). On this host sizeof(pool) was 3,136 bytes and 9,376 bytes respectively, including in-object bookkeeping and payload storage, excluding callers, stack temporaries and allocator/OS overhead. Capacity is retained even when empty. No timings or process RSS were measured.

The initial baseline lacked instance identity; final tests reject handles from a simultaneously live peer pool. This uses a host pointer to the pool as an illustrative identity only: it is not a nonforgeable guest capability, does not prevent ABA after pool destruction/address reuse, and cannot cross an actor boundary. No claims of secure actor isolation, explicit pin tracking, generation exhaustion execution, secure erasure, concurrent use, or production hard-RT bounds. A real implementation must bind authenticated actor/pool incarnation, object generation and lifetime; reserved memory remains charged until actual release. The fixed pool is a separate candidate, not evidence that it outperforms tracing or regions.

## Independent CI evidence and outstanding integration

The previous head `659bac89ebbfdf9e91189dfbc8e88d742f4945a3` and tree `42e4c931cd19727456b10772843a434b6a191a2d` ran six bounded models and both previous native experiments in [workflow 49118272030](https://github.com/atto-lang/atto-spec/actions/runs/49118272030); five real jobs succeeded. The independent [spec lint run](https://github.com/atto-lang/atto-spec/actions/runs/49118272103) executed and failed with 43 findings in existing spec chapters (duplicate numbers and example syntax). Do not bypass lint or treat it as an admission failure. The new pool changes require a fresh exact-head CI run. No private source mirroring needed for the prior stepful workflow. No guest parity gain or collector default decision.


## Bounded pool identity and capacity accounting

[Two-pool finite model](../research/actor-pool-accounting-model-v1.mjs), exact locally executed blob `e21611a46360a5625cb1aa57ccd09b4328f8e83c`: 625 reachable states, 12,500 operation decisions, 2,000 accepted transitions and 10,500 rejections. Mutants admitting foreign-pool releases, stale-generation releases and generation wrap are detected in 1,000, 1,000 and 500 state/operation pairs respectively. Model slots partition into live, reusable free and permanently retired at exhaustion; allocation advances generation and release preserves it. Invalid operations leave state unchanged by returning no transition. This exhaustive finite abstraction uses fixed logical pool identities, two slots per pool and two generations; it does not prove the native free-list implementation, address-reuse safety across pool lifetimes, actual concurrency or guest capability semantics. No collector policy or backend admission changed.
