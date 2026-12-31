# Task representation equivalence v1

Status: proposed clarification of existing TARGET semantics; not a new syntax, ABI or compiler certification. Tracks #620. [Typed task payloads](typed-task-payload-sync-v1.md), [TaskFuture control](task-future-control-v1.md), [runtime control loop](runtime-control-loop-v1.md) and [scheduler locality](scheduler-locality-single-threaded-parity-v1.md) remain authoritative.

## Logical tasks and physical implementation

A task is a logical execution with an identity, scope, owned state, continuation, cancellation and result receipt. A stackful fiber, virtual thread or compiler-lowered stackless continuation may implement it. No physical stack layout, carrier identity, OS thread count or scheduling order is implied by the word task. Ordinary task<T> remains independently scheduled; sync task<T> remains inline and subject to its same-thread continuation proof. An ordinary await resumes the same logical task, not a newly spawned child.

## Representation-neutral observations

For a fixed admitted source program, target capability profile, inputs and equivalent legal logical scheduling choices, the projection of the guest trace onto language-level events must agree: ordered effects, evaluated arguments, live values and ownership, nested call returns, task-local identity and values, error/result payload, scope settlement and exactly-once cleanup. Internal park/resume machinery and physical carrier IDs may be erased, but not observable effects. A ready await need not yield; do not require identical physical scheduling or deterministic outcomes for different legal interleavings. Explicit thread-local state, physical placement, timing and target-specific resources are separately qualified observations, not erased when a program explicitly depends on them.

Nested suspending calls preserve live caller state and return to the correct call site, with no repeated prefix effects. Cancellation at a legal observation point follows existing TaskScope and guard rules, preserves committed success, unwinds live cleanup obligations once in required order, and cannot allow another guest activation before physical exit/retirement fences permit it. Logical cancellation and physical quiescence are different. Migration, when permitted by placement, borrow, FFI and actor-state rules, must not change logical task identity or its task-local storage. Pinned and single-threaded profiles retain their stronger restrictions.

## Evidence

Require at least: nested suspension and return with distinct caller locals; ready await; cancellation before and after wake; exactly-once cleanup; task-local continuity after legal migration; no migration of pinned or inline work; and negative duplicate-resume / early-retirement controls. Record profile and schedule decisions separately from the projected trace. Compare only comparable profile capabilities; unsupported semantics must fail closed under existing rules. Use the existing portable task suite and locality matrix rather than create a competing task ABI.

A bounded stack/continuation model may demonstrate reference trace agreement but cannot certify compiler lowering, physical parking, memory ordering, fairness, full AOT, zero GC or runtime parity. Backend claims require actual compiled Atto guests, exact source/compiler/artifact identities, executed steps and authenticated receipts; missing evidence remains NOT_EXECUTED.
