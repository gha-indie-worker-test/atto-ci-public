# Virtual actor partition and generation fencing reference

Companion to #1468, #1477, #1483 and #1487. One logical actor, two hosts,
three generations and two durable writes. A disconnected host retains its local
token; the serialized trusted directory may revoke it and assign a new generation
to another host. Storage compares authority, generation and publication status at
the same atomic commit point. Publication requires restoration. Connectivity
toggles independently. TLC checks the safe model and requires specific invariant
violations for stale-write and premature-publication mutants, and migration and
write reachability witnesses.

This is a bounded safety model of a single trusted authority and storage gate,
not an implementation of consensus, failure detection, network transport,
physical actor termination, or a liveness proof. The storage gate must not be
implemented as a separate check followed by an unfenced write. Reconnected stale
hosts may still run locally but cannot commit using old tokens. No production
backend or compiler guest parity claim.

Run `bash formal/replay_virtual_actor_partition_fence.sh /path/to/tla2tools.jar`.
Tool release is recorded in hosted logs; no immutable dependency-closure claim.
