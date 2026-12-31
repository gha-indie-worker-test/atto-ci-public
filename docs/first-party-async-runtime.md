# First-party concurrency and asynchronous runtime (normative proposal)

Standard Atto applications MUST NOT require a user-installed concurrency runtime, executor, reactor, or Tokio-equivalent library to use language-level await, tasks, actors, or standard asynchronous I/O. The compiler/runtime/standard library MUST provide and initialize the required services without application-level executor setup.

Required services: stackless continuations, scheduling, task and actor futures, timers, cancellation, deadlines, structured concurrency, channels, streams, backpressure, async synchronization, networking, filesystem I/O where supported, blocking-operation isolation, supervision and deterministic shutdown. APIs MUST compose across services with explicit effects and ownership. Preserve existing source syntax.

Single-worker, shared-worker and hungry-actor execution use the same continuation semantics. Hungry actors have exclusive dedicated execution threads (or explicitly specified host equivalents), local queues, no migration or stealing, and safe external wakeups. Strict single-OS-thread profiles must reject incompatible dedicated-thread requests rather than silently weaken guarantees.

Stackless suspension, bounded native calls, iterative dispatch and actor-local frame budgets are independent requirements. Require AOT and zero-GC-capable continuation management in applicable profiles.

Backend implementation dependencies (including Tokio) are permitted if internal, qualified and invisible to Atto application APIs and setup. Optional third-party libraries and custom executors may extend the platform, never substitute for required standard services. Embedded/freestanding profiles must explicitly declare unavailable services. No mandatory global reactor thread; eliminate unused services where practical.

## Release gate
Compile and execute a canonical Atto-only networked concurrent application using only standard platform modules, without third-party runtime dependencies or manual executor initialization. Exercise ready/pending await, timers, channels, streams, cancellation, deadlines, backpressure, supervision, shutdown, and hungry-actor affinity where supported. Require exact-head executable receipts across Tier-1 profiles; zero-step CI is NOT_EXECUTED. No host-only test establishes guest parity.

Related: #620; atto-lang/atto-platform-conformance#1677. This proposal is not implementation evidence.

The authoritative requirement register (deduplicated CONT/FV/HUNGRY/ASYNC rows with priorities, plus backend-maintenance pricing and host-native delegation) is [proposals/continuation-runtime-requirements-v1.md](../proposals/continuation-runtime-requirements-v1.md); this document is a summary.
