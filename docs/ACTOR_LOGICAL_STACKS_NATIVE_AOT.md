# Actor-owned logical frames for .NET Native AOT

Status: **runtime host implementation candidate, not yet compiled or executed on an exact-head runner**.

## What the current implementation actually provides

Each serial `ActorRuntime.ActorCell` has exactly one independent
`ActorFrameStack` and exactly one existing actor-private `ActorArena`.
The stack reserves a bounded slab **inside that arena's persistent allocation
region** on first push. It has no separate unmanaged allocator and does not
change the arena/process native budget accounting.

- The default logical stack budget is one quarter of the actor's persistent
  native capacity, capped at 64 KiB, unless `ActorStackBytes` is set.
  `ActorMaxStackFrames` defaults to 256, capped at 1024.
- `PushStackFrame` / `PopStackFrame` enforce LIFO. Frame contents are
  addressed through exact-issued actor-local handles, not native pointers.
- A new frame's contents are zero. Popping immediately scrubs its bytes.
  The backing slab stays reserved for the actor incarnation to avoid
  fragmentation in the non-compacting arena, and is scrubbed/freed on actor
  retirement. Frame handles are invalid forever after pop, including if
  the same offset is reused.
- Parent frames may be read or written while children exist, but cannot be
  popped until every child has been popped.
- The stack survives **physical actor turn** exit, so a new admitted owner turn
  may read a retained frame. An expired `ActorContext` cannot access it.
- Cross-actor frame use, off-carrier access and stale turn replay all fail
  through the existing `ActorArena` physical-turn and capability checks.
- Retirement blocks **new pushes**; active-turn cleanup and final arena
  reclamation follow existing quiescence gates. An explicit JSON converter
  denies serialization and deserialization of frame handles; no `ActorRef`
  message can grant native-frame authority. Other wire formats must enforce
  the same no-authority policy.

## What separate stacks mean (and do not mean)

These are **per-actor logical activation/continuation frames backed by
per-actor native guest memory**, not independent .NET machine stacks, new
OS threads, switched CLR call stacks or copied C# stacks. Carrier threads
continue to use ordinary Native AOT machine stacks. Actors do not pin one
carrier thread each.

An actual guest `await` must be compiled into an explicit suspended
continuation: spill *typed* live locals into these actor-owned frame bytes,
close the physical turn, then reenter a **new authenticated physical turn**
and restore them. No machine stack pointer survives suspension. This
runtime change supplies only the bounded storage and frame lifetime edge.
The compiler has not yet emitted those spills, typed layouts, destructor
schedules, unwind edges or resume tickets.

The current `ActorMessageHandler` remains synchronous. C# `async void`
must not be mistaken for an actor continuation. Source `define actor`,
`rt borrow`, `rt take`, `critical-read` / `critical-write`, typed
`select` and actor failure/supervisor lowering remain separate compiler
and runtime milestones.

This host feature does not prove zero GC: stack frame **bytes** are unmanaged,
but frame handles, actor metadata and CLR control flow are managed. Nor does
an in-process UNTRUSTED carrier domain provide an OS/tenant sandbox.

## Parity and acceptance

Java's `ActorHeapAdmission` currently denies unverified zero-guest-tracing
claims. LLVM's `STACK_TRACE_EXECUTION_STORES` separates ExecutionId,
ContinuationHandle and AllocationDomainRef, and explicitly reconstructs
logical history rather than retaining pthread stack pointers. The .NET stack
follows this *logical versus physical* distinction, without yet implementing
LLVM's native continuation trace ABI.

`ActorFrameStackSelfTest` exercises independent actor stacks,
cross-turn frame persistence, stale/foreign frame denial, LIFO,
stack/frame quotas, zeroed reuse, budget accounting and quiescent stop.

Required before parity certification:

1. Execute the changed .NET test host at this PR's exact commit and tree.
2. Execute strict Linux and Windows .NET Native AOT build and host tests; record
   the actual native artifacts, workflow/run/job IDs and non-skipped assertions.
3. Add compiler-owned typed frame descriptors, owner-checked spill/restore,
   generation-fenced single-claim resume, checked borrow/drop on every unwind,
   bounded recursion, supervisor fault propagation, and cancellation cleanup.
4. Execute the **same** `.atto` actor/await/select guest corpus under Java,
   LLVM and .NET. Report host-only and parser-only evidence separately.
5. Preserve private source and exact-tree security restrictions. No copied
   private source to an unapproved CI carrier, no synthetic certification.

Until (1)-(4) execute, this implementation remains **NOT_CERTIFIED**
for source guest, native-stack or end-to-end AOT actor parity.

## OresVmHost two-external-await scalar profile

The VM-host scheduler now supports a separate bounded compiler-emitted profile
for a scalar actor method with two distinct external `Future<int>` inputs.
The generated code uses the existing `ActorPumpStep` admission/WAKE path. Its
program counter, saved input and first awaited result occupy three 64-bit
words in the actor's native stack region, allocated through `ActorNativeArena`.
One slot is reserved per live logical receive and authenticated through the
current dispatch scope. All native backing is charged to the host and process
budgets. An explicitly configured per-receive stack allowance must cover the
24-byte frame. Physical turn retirement scrubs the slot on completion,
cancellation or fault. Actor retirement frees and refunds the stack after
all logical turns and external pins have settled.

The typed profile accepts precisely the two sequential awaits and checked
scalar state update emitted by `ActorAwaitSourceEmitter`. The external futures
are supplied by the trusted host. This profile still uses managed control
objects and Task references. General nested callee PCs, reference roots,
source-level socket admission and allocation-instrumented zero-GC are future
work. The preceding `ActorRuntime.ActorCell` frame-storage description pertains
to the distinct synchronous ActorRuntime path.

### VM-host carrier domains

Each trusted actor registration now binds an immutable `ActorKind.Private`
(isolated) or `ActorKind.Shared` execution domain. The automatic pump submits
DATA, WAKE, producer and supervisor CONTROL turns to this domain. The old
registration overload continues to select private actors. The VM host accepts
`ActorDispatcherOptions` for distinct worker counts, queue capacity and
locality-steal grace. The legacy `maxActorWorkers` argument configures the
per-domain worker limit. A one-worker configuration is per domain; global
caller-driven single-thread debugging remains a separate scheduler profile.
The trusted-in-process VM denies `ActorKind.Untrusted` admission until the
hostile-tenant VM boundary is wired. Trusted manual dispatch remains a host
entry point; the automatic pump carries the domain-routing guarantee.
