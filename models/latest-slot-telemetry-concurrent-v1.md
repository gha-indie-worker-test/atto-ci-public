# Latest-slot telemetry: bounded concurrent history reference

Companion to proposed sequential contract #1474; independent model, no dependency on its merge. Noncritical lossy observations only. No actuator commands or safety messages.

Three clients each issue one publish(0), publish(1), take or close. Every schedule preserving each client's invocation, abstract atomic step and response order is explored from three initial states (open empty, open pending, closed pending). The independent prefix-event oracle enumerates all sequential orders consistent with real-time precedence, comparing per-client results and abstract quiescent state (closed, pending identity/value, next identity). This is stronger than checking return values alone; the final state is an abstract observation, not a claim about public runtime introspection.

Four deliberately incorrect candidate transitions: stale publish admission, stale take, dropping pending data on close, and identity assignment from a stale snapshot. Every mutant must produce a non-linearizable history. Run with Node 22+:
`node models/latest-slot-telemetry-concurrent-v1.mjs`

Limits: three operations, three selected initial states, sequentially consistent abstract atomic transitions, completed histories only. No proof of production linearization points, weak memory, unbounded clients, sequence overflow, liveness, scheduling latency, or physical safety. The candidate is not a production queue. No compiler or backend has been qualified. Backend adoption requires actual queue operations, recorded invocation/response histories, independent identity-aware oracle, concurrency stress, and exact revision evidence.
