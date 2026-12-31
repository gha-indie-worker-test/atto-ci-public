---
layout: whitepaper
title: "Deterministic Memory Reclamation Without Garbage Collection"
permalink: /whitepapers/25-deterministic-reclamation.html
description: "Avoiding a tracing collector is useful only when object lifetimes remain safe and memory is reclaimed reliably."
---

# Deterministic Memory Reclamation Without Garbage Collection

**Technical Papers · Paper 25 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Avoiding a tracing collector is useful only when object lifetimes remain safe and memory is reclaimed reliably.

## The AttoLang direction

Combine ownership transfer, lexical destruction and bounded regions; delay reclamation until outstanding borrows, tasks and I/O are quiescent. Shared cyclic structures require an explicit policy.

<figure class="wp-figure">
  <img src="/whitepapers/assets/25-deterministic-reclamation.svg" alt="Ownership and resource reclamation: Allocate under owner; Transfer or borrow; Release at lifetime boundary. Normal exit: destroy once; Cancellation: reconcile ownership." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/25-deterministic-reclamation.svg" aria-label="Open full-size SVG diagram for paper 25">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Scope and worked example

A request opens a file, allocates a buffer and starts an asynchronous read. If cancellation races with completion, the buffer must remain alive until the I/O system ends its access. If the result is transferred to a receiver, the sender may close its own file but must not free the receiver's buffer. Deterministic eligibility for release is not a promise of a fixed release duration.

## How other runtimes reclaim memory deterministically

- **Rust** frees values when their owner goes out of scope (`Drop`). Freeing a long linked list by recursive drop can overflow the stack, so such types implement `Drop` with a loop.
- **Swift and Objective-C** use automatic reference counting (ARC). Every copy of a reference updates a count, cycles leak unless broken with `weak` or `unowned` references, and the compiler removes redundant count operations.
- **Koka and Lean 4** use Perceus-style reference counting, a compile-time analysis that reuses a uniquely owned cell in place, so many functional updates allocate nothing.
- **Region allocation** frees everything in one step. Examples are arenas in compilers, per-request pools in Apache (APR) and nginx, and MLKit's inferred regions. It is cheap, but objects cannot outlive their region.
- **Asynchronous I/O complicates ownership.** With `io_uring`, the kernel holds a buffer until the operation completes, even if the request is cancelled. Rust libraries such as tokio-uring and glommio therefore take ownership of the buffer for the duration of the operation and hand it back with the result.
- **Process exit is the coarsest region.** Many short-lived programs deliberately skip freeing memory at exit. Atto's actor heaps apply the same idea to one actor: when it stops, its whole heap is released at once.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Ownership domains | Associate destruction authority with one current owner or a specified shared lifetime policy. | A moved value may be destroyed by its former owner. | Track allocation identity and owner changes through moves. |
| Borrowing | The source lifetime must encompass every valid borrow. | A reference may remain usable after its arena is reset. | Reject a borrow escaping a shorter-lived region. |
| Partial initialization | Record which fields are initialized and release those fields exactly once. | Uninitialized memory may be passed to a destructor. | Inject failure after every initialization step. |
| Destruction order | Close dependent handles before their backing storage is released. | Freeing a buffer before a stream closes causes invalid access. | Record and assert dependency-aware cleanup order. |
| Arena lifetimes | Reset only after all surviving values are promoted or separately owned. | An outgoing message may retain an arena pointer. | Test transfer across reset and reject escaping references. |
| Shared references | Specify weak references or cycle handling rather than promising automatic reclamation. | A cycle can retain every object indefinitely. | Construct cyclic and acyclic graphs and report supported behavior. |
| Mailbox disposal | Define ownership on rejection, delivery and closure; release every dropped payload once. | A shutdown race may lose or double-release a queued item. | Exercise concurrent send and close with allocation identity logs. |
| Async cancellation | Delay release until the callback or I/O subsystem relinquishes access. | Cancellation can free memory still used by native I/O. | Control completion and cancellation interleavings. |
| Failure handling | Separate recoverable actor failures from process termination that bypasses cleanup. | A supervisor may report cleanup despite abrupt process death. | Inject both actor and process failures; inspect promised outcomes. |
| Bounded cleanup | Budget iterative or deferred cleanup with a finite queue and exhaustion policy. | Recursive destruction can overflow the stack or delay unrelated actors. | Measure maximum graph depth and cleanup backlog. |
| Allocator overhead | Track live, committed and reserved bytes separately. | An apparently low allocation count may hide high resident memory. | Measure high-water memory and idle retention. |
| Verification | Check exact-once release, surviving owners and invalid accesses in each backend. | A bounded state-space model cannot prove arbitrary runtime executions. | Run sanitizers where available and retain exact guest receipts. |

## Separate lifetime safety from release timing

Three events need different names. **Logical retirement** revokes the authority to create new accesses. **Reclamation eligibility** means all existing accesses and resource obligations have ended. **Physical release** returns storage to its allocator, which may retain the pages for reuse. A deterministic lifetime policy can establish the first two without guaranteeing when the host returns physical pages or when a managed collector runs. In particular, closing a file descriptor and collecting an unreachable wrapper are not the same operation.

For an exclusive allocation, let its abstract state be Live, Retired, Eligible or Released. Track one cleanup authority, outstanding loans, external access leases and a count of uncompleted dependent cleanup operations. The transition to Eligible requires retirement, no outstanding access, and satisfaction of the dependent cleanup obligations. A unique cleanup authority changes Eligible to Released. These conditions are an abstract protocol, not a mandated counter layout or API.

| Event | Safety condition | Resulting obligation |
|---|---|---|
| Move to mailbox | Admission wins and ownership is transferred | Sender cannot release; queue owns disposition |
| Retire frame | No new frame-derived loans | Existing asynchronous access must settle |
| Receive I/O completion | Matching operation identity and generation | End external access once |
| Cancel request | Cancellation is requested or accepted | Keep backing storage until actual access quiesces |
| Reset arena | All affected allocations eligible and destructors handled | Invalidate old allocation identities |
| Reuse slot | Previous generation released | No stale capability can access replacement |

An external completion may race with cancellation; use a single authoritative settlement state to prevent two terminal paths from both releasing the same resource. A cancellation acknowledgement is sufficient to end an access lease only when the host API explicitly guarantees that no future access can occur. Otherwise the operation must remain quarantined until completion or another documented fence.

## Worked failure trace: cancelling a read

Suppose an actor allocates a buffer in its request arena and submits a read to the host. Its timeout fires while the host still holds an address into that buffer. The actor returns an error to the caller, resets its arena, and begins another request at the same address. The original read subsequently completes and writes into the replacement request. Ordinary ownership checking of the guest variables alone would miss the external access.

The proposed repair is to acquire an external access lease before handing the address to the host, transfer its release obligation to the registered completion state, and keep that lease across logical cancellation. The completion path validates the operation identity, retires the lease once, and avoids resuming a cancelled continuation. Arena reset checks the lease or moves the still-live storage into a separately charged quarantine region. If the host can withhold completion indefinitely, the memory budget and policy must account for that possibility: do not promise bounded reclamation without a bound on the host's cooperation.

The same issue occurs with foreign callbacks, DMA, and buffers exposed through a shared mapping; each adapter must specify what actually fences future access. Process termination may release OS-owned resources without running guest destructors. Durable external effects require reconciliation rather than reliance on a destructor.

## Reclamation work is a schedulable resource

A large acyclic graph can be destroyed without a tracing collector, but deleting it may perform work proportional to the number of objects and edges. A chain of recursive destructors can exhaust the call stack. An iterative destruction queue avoids unbounded recursion, but that queue has a memory and progress cost. Under a hypothetical budget of 200 constant-cost cleanup steps per turn, a graph requiring 10,000 such steps takes at least 50 cleanup turns; that is a work count, not a time bound. If each step can invoke arbitrary host code, the bound is even less informative.

Charge deferred destruction to the owning domain until completed; bound the pending queue and define pressure behavior before allocating further. Cycles of strong shared references need a separate ownership topology, weak links or an explicit cycle-reclamation policy. An arena may reclaim a whole region containing a cycle if no reference escapes and required resource cleanup is independent of graph traversal. That fact does not make arbitrary cross-region cycles reclaimable.

## Evidence plan

Use a tiny state-space model with two allocations, one arena generation, one mailbox and one outstanding I/O lease. Enumerate retire, transfer, reject, cancel, complete, reset and reuse events. Assert no release with live access, no duplicate cleanup authority and no stale-generation use. Deliberately mutate reset to ignore the lease and cancellation to perform premature cleanup; the checker should reject both. Generalizing to arbitrary region graphs and weak-memory implementations requires further proof.

Guest fixtures should record allocation identity, acquire/release events, file-handle cleanup, allocator bytes and high-water retention; test cancellation before submission, after submission, after completion, and during shutdown. Distinguish sanitizer coverage from proof and distinguish guest logical release from host GC. The pinned [compiler/runtime editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#5-ownership-and-allocation-across-managed-and-native-runtimes) motivates uniform ownership semantics even when storage strategies differ. See [Paper 52](52-custom-heap-allocations.html) for allocator accounting and [Paper 31](31-ownership-verification.html) for the proposed ownership proof obligations.

## Evidence status

Test leaks, double destruction, cancellation and escaped references; report host GC separately from guest GC. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 03](03-memory-ownership-and-zero-gc.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

