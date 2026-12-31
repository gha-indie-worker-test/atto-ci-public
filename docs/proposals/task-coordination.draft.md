# Structured task coordination and cooperative cancellation

Draft; NOT_EXECUTED.

C++ latch/barrier/stop-token inspiration: https://en.cppreference.com/cpp/thread/barrier and https://en.cppreference.com/cpp/thread/stop_token. Reuse existing Future, task, select and cancellation infrastructure. Actor waits suspend rather than park threads; phase generation prevents stale arrivals; cancellation and deregistration have explicit semantics. Test lost wakeups, cancellation races, phase rollover, exactly-once completion and bounded liveness assumptions.

Preserve actor isolation and core/alloc/std layering. Mini inclusion requires explicit profile review. Record exact-head guest evidence and bounded proof assumptions.

Tracking: https://github.com/atto-lang/atto-spec/issues/881
