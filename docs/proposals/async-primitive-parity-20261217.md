# Proposed async primitive parity contract

Status: draft, not normative until reviewed. Preserve existing task/await/with syntax and explicit suspension effects; no new keywords. API names are candidates, not verified signatures.

P0: join, try_join, join_all, all_settled, OnceCell, OnceLock, AsyncOnceCell, TaskGroup, OneShot.
P1: LazyCell, LazyLock, AsyncLazy, race, Notify, Barrier, WaitGroup, WatchChannel, BroadcastChannel, AsyncSemaphore, AsyncMutex, AsyncRwLock, parallel_limit, map_limit.
P2: SharedFuture, SingleFlight.

Fixed-arity join multiplexes child continuations in the same logical task, unlike independently scheduled task children. Preserve result order, affine consumption, bounded fair polling and cancellation cleanup. try_join cancels unfinished owned branches on failure and retires them before returning; all_settled records every terminal outcome. Borrowed/external work requires explicit ownership policy. No implicit spawn or blocking. Specify select/race loser disposition and tie policy.

OnceCell is actor/local; OnceLock supports explicitly shareable values and synchronous initialization; AsyncOnceCell parks waiters cooperatively. State transitions Empty -> Initializing(epoch) -> Ready; failure/cancellation returns to Empty only after initializer retirement. Exactly one successful publication per lifetime, no partial visibility, release/acquire publication, stale epoch rejection, no lost wakeups, cancellation-safe waiter removal. Recursive initialization must be rejected where detectable; document cross-task dependency cycles. External initializer side effects are not exactly-once. Shared values require existing ownership/capability checks.

Compose with await, with, task, actors, TaskFuture, ActorFuture, channels, streams and Rx through typed adapters. Preserve deadline, cancellation, backpressure and suspension effects; reject suspending callbacks in non-suspending positions. Single-thread and multi-thread modes must have equivalent observable contracts. AOT fixed-arity frame specialization is an optimization, not a universal zero-allocation guarantee. Zero-GC capable execution; no mandatory userland executor. API functions snake_case, types UpperCamelCase. Verify actual signatures against existing spec before promotion.