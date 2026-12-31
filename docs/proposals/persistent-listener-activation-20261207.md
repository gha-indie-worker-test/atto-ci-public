# Persistent listener conformance and failure matrix

Status: draft design; no implementation or test evidence claimed.

## Goal
Maintain long-lived TCP/broker connectivity while business workers scale to zero, using existing managed infrastructure or a specialized Atto listener.

## Proposed contract and work
Require executable fixtures across Java, LLVM, Forge, Cranelift, Rust, .NET, WASM and JS where capabilities permit. Unsupported raw TCP targets must report explicit capability rejection, not a pass. Test zero-worker activation, multiplexed subscriptions, per-channel ordering, duplicate delivery, bounded backpressure, broker disconnect, worker timeout, crash before/after durable handoff, stale lease, rolling drain and replay. Model invariants: no upstream ack without durable ownership or committed effect; stale epochs cannot commit; bounded in-flight work; no lost wakeup under fair scheduling and eventual service recovery. Use a bounded state model with crash/restart and nondeterministic duplicate events; report bounds and counterexamples, not universal proof. Require real hosted integration evidence separately from mock tests. Benchmark idle and active resource usage with reproducible configuration.

## Admission gate
Implementation, meaningful failure tests and documented capability limits are required before promotion.
