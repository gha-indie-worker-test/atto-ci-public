# Latest-slot telemetry reference v1 (proposed)

Scope: noncritical, lossy observation streams such as simulated temperature or dashboard readings. This is **not** an actuator command, fault notification, safety channel or hard real-time profile.

## Sequential contract

- The slot is initially empty and open; maximum occupancy is one.
- Publish while open accepts an immutable observation, with a monotonically assigned abstract sequence. A pending observation is replaced rather than queued; report accepted versus replaced.
- Take consumes the newest pending observation exactly once; an open empty slot reports empty.
- Close is idempotent; it rejects subsequent publications and preserves the pending observation for one final take; closed empty reports closed.
- Payload identity is distinct from publication identity, including equal-valued successive publications.

The executable finite oracle at `models/latest-slot-telemetry-v1.mjs` compares a state-machine implementation against an independent trace-prefix specification for all histories of length zero through seven over two publish values, take, close. It detects four deliberately incorrect variants. Run with `node models/latest-slot-telemetry-v1.mjs`.

## Qualification boundary

This checks finite sequential histories only. It is not a proof of concurrent linearizability, liveness, bounded execution time, nonwrapping production sequence IDs, memory ordering, or actual compiler/runtime parity. For each supported target, require actual runtime/guest execution with repeated payloads, replacement, closure/drain, and concurrent publication/consumption tests, exact source and test provenance, and explicit unsupported reporting. Do not reuse this lossy policy for reliable command or fault traffic.

Backend qualification: LLVM, Forge, Java, .NET, Rust, Cranelift, Wasm, JS, HDL and embedded are all NOT_EXECUTED by this reference. No new syntax or ABI is proposed.
