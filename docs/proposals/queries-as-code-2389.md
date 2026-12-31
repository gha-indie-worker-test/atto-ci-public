# Proposed executable test matrix
Each case requires real AOT guest execution, expected result and exact backend revision; no passing status for unexecuted tests.
| Case | Oracle |
|---|---|
| Empty range then insertion | Invalidate result |
| Absent key then insertion | Invalidate result |
| Conditional read switches A to B | Subsequent A update does not invalidate; B does |
| Two subscriptions in group | Same committed snapshot |
| Concurrent phantom transaction | Serializable outcome or retry |
| External I/O in retry body | Compile rejection |
| Outbox crash/retry | Stable idempotency key; no lost committed intent |
| Branch fork and update | Parent unchanged |
| Different authorization scopes | No cached result leakage |
| Delta vs full recompute | Equal results after each edit |
| Cancel/evict/terminate | Leases released, bounded retained bytes |
Run in single-thread and multithread modes. Include randomized edit traces, fault injection and unsupported-feature negative cases. This is a test plan, not executable evidence.

Tracking issue: #2389
AI-assisted: GPT-6.2.
