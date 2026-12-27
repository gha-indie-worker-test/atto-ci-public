# Candidate strict FIFO physical progress trace
Complements #1343 (conditional FIFO theorem), #1492 (independent service), and RML-04 in docs/reactor-mixed-load-evidence-v1.md. No new runtime scheduler. Scope: a finite closed cohort, at least two CPU workers, no affinity, priority, parking, migration during claim, or arrivals after initial readiness. Each task ID is unique for the run. The profile is deliberately narrower than general Atto runtime semantics.

Run `node formal/MulticorePhysicalProgressTrace.mjs`. Profile: workers (2–32), positive reduction quantum, ordered unique task IDs (more than workers, max 128). Events in observed linearization order:
- dispatch(worker, task): claim an idle physical worker for the FIFO head.
- reduce(worker, task, count): charge positive reductions to that claim; never exceed quantum.
- release(worker, task, outcome): physical release with done or exhausted quantum; only the latter requeues at tail.
- io_submit(id), control_submit(id): unique request IDs per domain, bounded FIFO.
- io_service(id, domain=reactor), control_service(id, domain=control): service the oldest recorded request independently of CPU occupancy. CONTROL service means publication, not execution of actor code.

A complete trace drains every task and service queue and must witness both service types with all configured CPU workers occupied, an exhausted quantum release, and subsequent dispatch of a task not in the pre-quantum dispatch wave. These are scenario witnesses, not a general liveness theorem. An accepted trace cannot establish truthful physical occupancy, actual instruction counting, uninstrumented guest correctness, elapsed time, or independent OS execution from labels alone. Trusted producers must derive physical claim/release and independent reactor publication from actual runtime events; logging must not introduce artificial synchronization or change scheduling. Do not certify guest parity from this gate or synthetic traces.

Local JS isolate replay: 6 valid of 24 service interleavings, 18 invalid service orderings rejected, 12 specific negative controls rejected. Exact model blob c119a295149954e83e99b764a2055000db9b183d. Hosted Node CI and all backend runtime/guest traces NOT_EXECUTED at creation. Next: adapt Java #3383 and Forge #986 existing mechanisms, then native LLVM, with real barrier-controlled CPU and I/O fixtures; preserve concurrent actor defaults and sealed state rules. Other scheduler profiles must have separately justified trace contracts, not be forced into strict FIFO.
