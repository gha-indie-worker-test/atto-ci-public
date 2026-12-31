# Primitive reservation ticket uniqueness and exhaustion

Java long and .NET ulong APIs use a monotonically increasing unsigned 64-bit ticket sequence. Zero denotes denial; UINT64_MAX is reserved as exhausted sentinel. Ticket identity is global per ledger, not recycled after refund; slot reuse is independent of ticket reuse.

The SMT model proves nonzero/non-sentinel successful tickets, strict order, uniqueness for consecutive admissions, and unchanged denial. Six UNSAT obligations, three SAT controls. A bounded boundary model covers starts around 2^63 and UINT64_MAX.

This proves the scalar issuance abstraction. It does not prove synchronization, per-slot map correctness, object/ticket cross-API exclusivity, liveness or actual allocator reclamation; those require executable implementation tests.
