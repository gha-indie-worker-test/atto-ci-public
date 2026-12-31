# Explicit concurrency, ownership and progress v1

**Status: OWNER-DIRECTED TARGET, 2026-12-13; compiler implementation and guest conformance NOT_EXECUTED.** This supplements [effects and lifetimes](../spec/23-effects-and-lifetimes.md), [field-sensitive borrowing](field-sensitive-borrow-effects-v1.md), [actor guarded lifecycle](actor-attached-state-and-lifecycle-v1.md), [runtime threading](runtime-threading-mode-v1.md) and [typed tasks](typed-task-payload-sync-v1.md). It does not override stricter existing guards or ratify new surface syntax.

## Design direction

Atto actors and supervisors remain concurrent and multithreaded by default; single-thread mode changes carrier count, not language safety rules. Preserve explicit colored functions (susp/suspends), explicit suspension, explicit concurrency, mandatory error handling, sealed state, and native ownership forms take!, borrow!, borrow! mut, copy!, share!. Do not adopt implicit concurrency or hidden waits from other languages. Go inspiration is limited to existing channel concepts.

- Ada/SPARK: protected operation effects, nonblocking critical bodies, ordered resource admission, priority ceilings for a separately verified real-time profile.
- Pony: actor isolation, capability-based sharing and ownership transfer, with an additional execution-local versus actor-local distinction because Atto allows concurrent actor handlers.
- Kotlin: transitive suspension effects, typed latent effects, structured task lifetime and cancellation; do not insert an invisible suspending join at scope exit.
- Par (⅋): linear/session typing, endpoint duality and resource/protocol progress proofs. Do not adopt automatic concurrency, universal linearity, or a universal termination restriction.

## Mandatory suspension safety

At each potential suspension or continuation/lifecycle boundary, typed CFG/MIR must consider every live loan including derived aliases, closure captures, deferred uses, exceptional/cancellation edges and latent effects. Reject mutable loans crossing the boundary unless a verified proof establishes ALL of: (1) allocation and owner outlive continuation and cleanup; (2) valid storage/provenance under relocation or migration; (3) exclusive or noninterfering access across all concurrent handlers/tasks, not merely actor identity; (4) synchronization rights remain valid without holding a progress-blocking resource; (5) generation fencing and physical quiescence prevent restart, cancel, or reclamation invalidation. Pinning alone is insufficient. Unknown indirect effects fail closed. Last-use NLL may end a loan before suspension; owning independent data may survive when its own lifetime permits. Immutable loans still require existing lifetime and sharing proofs.

Ordinary sealed-state critical-read/write callbacks cannot suspend, escape, send, spawn, reenter or nest guards under the existing actor guarded lifecycle rule. No exception based solely on serial actors, single-thread mode, or a nosusp annotation. A future segmented state protocol would require a separate approved contract with release, reacquisition and revalidation, never a retained ordinary guard. A copied snapshot may be stale after resumption; revalidate or reserve atomically.

## Effects and progress

Keep source coloring and existing admitted effect declarations. Derive conservative internal facts for may-suspend, may-park-carrier, lock/admission dependencies, waits, spawn, cleanup, and projected reads/writes; these are IR facts, not new keywords. Apply transitive summaries to dynamic calls, closures, destructors, generic substitutions and FFI. A non-suspending function is not necessarily nonblocking, terminating, or deadlock-free. No hidden suspension is introduced by guard acquisition or scope cleanup: preserve existing explicit admission contracts; reject an operation whose progress requires a forbidden wait.

Use strict ordering for verified nested resource acquisitions outside existing non-nestable ordinary state guards; require every possible acquisition path to respect the well-founded rank order (including ties, aliases and callbacks). Do not claim global deadlock freedom from lock order alone. Require fair, non-parking admission under documented scheduler assumptions. CONTROL progress must not depend on DATA capacity or application locks; supervisor lifecycle waits must release resources required by children. Preserve incarnation fencing and exactly-once supported cleanup.

Structured child tasks require a lifecycle owner, explicit completion or cancellation/join on every exit path, including exceptions. A verified detached task has an explicit alternate owner. Cancellation is not physical retirement; preserve mandatory failure handling.

## Par-inspired protocol verification (design track)

Use existing Atto generic types and ownership machinery first, rather than introduce protocol grammar. Model endpoints as affine/linear resources indexed by protocol state, with send/receive transitions, choices, recursive states, close and explicit cancellation. A transition consumes or invalidates the old endpoint state; peers have dual compatible actions. Reject wrong message/order, use of consumed endpoint, unauthorized duplication, and incomplete protocol disposal; affine abandonment requires an explicit cancellation/cleanup contract. No unchecked type cast or ordinary share operation may manufacture a live endpoint. Protocol fidelity alone does not prove global progress: require a compositional dependency/progress proof (e.g. priority constraints or a restricted linear-logic calculus) for any advertised deadlock-free subset. Specify bounded buffers, alternative waits, cancellation, external dependencies and fairness assumptions; unknown dynamic topology is not certified deadlock-free. Do not automatically parallelize guest expressions or add hidden awaits. Exact endpoint API and source syntax remain unratified.

## Conformance target matrix

Each case is NOT_EXECUTED until exact-source guest evidence exists. Reject cases require stable semantic diagnostics before artifact emission, not generic parse failures. Positive cases require real execution with observable invariants and cleanup counts. Run equivalent fixtures in single-thread and default multithread configurations across supported atto-source.* compilers.

| ID | Expected | Case |
|---|---|---|
| PROG-01 | reject | actor-state mutable loan live across await |
| PROG-02 | reject | projected mutable alias captured by callback across select |
| PROG-03 | reject | hidden suspension through indirect call while guard live |
| PROG-04 | reject | guard retained across send, spawn, yield or nested acquisition |
| PROG-05 | accept | NLL last use ends ordinary loan before await |
| PROG-06 | accept when proven | exclusively owned continuation-local mutable loan with full pin/outlives/noninterference/cleanup proof |
| PROG-07 | reject | pinned actor-heap loan without exclusivity |
| PROG-08 | reject | deferred cleanup retains otherwise apparently dead mutable loan |
| PROG-09 | reject | cancellation/restart can invalidate live loan |
| PROG-10 | accept | copy scalar out of guarded state, release, suspend, revalidate |
| PROG-11 | reject | lock rank inversion or unproved alias/tie |
| PROG-12 | reject | nosusp callback may park carrier inside critical region |
| PROG-13 | accept | ordered acquisitions of independently verified resources outside ordinary state guards |
| PROG-14 | runtime | full DATA mailbox does not prevent CONTROL cancellation/panic processing |
| PROG-15 | runtime | supervisor shutdown does not hold child-required resource |
| PROG-16 | reject | child task escapes scope without owner or explicit join/cancel |
| PROG-17 | runtime | cancellation fences retirement until physical quiescence |
| PROG-18 | reject | protocol transition sends wrong message or out of order |
| PROG-19 | reject | consumed endpoint reused or duplicated |
| PROG-20 | reject | unmatched dual endpoint or incomplete linear close |
| PROG-21 | accept when proven | dual endpoints complete a finite typed exchange |
| PROG-22 | reject certification | cyclic mandatory waits lack progress proof |
| PROG-23 | accept when proven | cyclic topology with verified acyclic progress dependencies |
| PROG-24 | reject certification | bounded-buffer/alternative-wait/external-dependency obligations omitted |
| PROG-25 | runtime | same semantic safety in single and multi carrier modes |
| PROG-26 | runtime | fair reader/writer progress under stated scheduler assumptions |

Formal work: model mailbox and supervisor progress in SPIN/TLA+, bounded cancellation and retirement interleavings, and mechanize ownership preservation/progress for a restricted session calculus before claiming deadlock freedom. Separate proof assumptions, finite model checks, runtime tests and backend guest evidence. No claim of global deadlock freedom for arbitrary programs or external services.

References: [Par language](https://par.run/book/introduction), [Par process syntax](https://par.run/book/process_syntax), [Pony reference capabilities](https://tutorial.ponylang.org/capabilities/reference-capabilities.html), [SPARK concurrency](https://docs.adacore.com/spark2014-docs/html/ug/en/source/concurrency.html), [Kotlin structured concurrency](https://kotlinlang.org/docs/coroutines-basics.html), [Manifest Deadlock-Freedom for Shared Session Types](https://doi.org/10.1007/978-3-030-17184-1_22), [Asynchronous Session-Based Concurrency](https://lmcs.episciences.org/14412).

## Verification boundary and certificates

For each verified concurrency region, compiler facts must identify resource incarnations, required completion obligations, possible wait alternatives, eligible producers, and finite capacities. Unknown callees or topology cannot satisfy a proof by omission. A strict resource-rank certificate proves absence of cycles in the represented mandatory dependency graph only; also prove the existence of enabled completion sources, no abandoned linear obligations, and non-parking executor admission. Acyclic lock ordering alone is not a system liveness certificate.

For a finite transition system, distinguish (a) a reachable closed runnable class with no semantic progress, which witnesses a livelock trap, (b) a reachable nonproductive cycle with an exit, which may livelock under unfair scheduling, and (c) a proof that every admissible execution eventually settles or produces required progress. The absence of (a) does not establish (c). A well-founded rank decreasing on every nonproductive transition is a sufficient certificate for bounded internal work; use separately stated scheduler/environment fairness when ranking decreases only on eligible steps. Cancellation must discharge obligations or report an explicit unresolved outcome; a timeout is not proof of successful work or physical retirement.

Cross-backend refinement must independently check source-derived facts, proof validity and observable emitted guest behavior. Record MODEL_ONLY, HOST_ONLY and COMPILED_GUEST evidence separately; reject unsupported target capabilities rather than silently weakening a requested guarantee. The [closed-trap conformance probe](https://github.com/atto-lang/atto-platform-conformance/pull/2281) supplies bounded model evidence, not proof of arbitrary Atto programs. Atto Mini inherits applicable static checks without requiring a full actor scheduler or distributed runtime.
