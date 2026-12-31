# Record partial initialization: bounded AOT reference model

Extends the one-resource abstraction in language/record-aot-no-gc-v1.md.
Candidate cleanup refinement, not a new syntax or production ABI.

Three fields with distinct exact ASCII labels; every source permutation, all
copy/move/borrow role combinations, and trap/cancellation immediately before
or after each field's committed initializer. Static duplicates are rejected
before storage reservation or any initializer. The fixed-size arena charge
is 24 bytes, not a mandated target layout. Construction uses canonical
slots independently of source evaluation order. Committed moves remain
consumed after failure; uncommitted moves retain the source. Cleanup is
modeled in reverse initialization order, releases each committed loan once,
and returns the storage charge without a collector. On success the record
is published then explicitly destroyed in this test. Failures never publish.

The model is bounded and assumes authorized, synchronous field actions with
nonthrowing deterministic cleanup. No recursive payloads, real allocator,
async destructor semantics, physical memory scrub, Unicode collation or
compiler refinement is proved. Reverse cleanup is a candidate implementation
discipline, not a new user-visible destructor ordering guarantee.
