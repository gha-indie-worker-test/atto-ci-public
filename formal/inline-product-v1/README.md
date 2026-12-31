# Inline product interval lemmas v1

Scope: integer-offset reference model for nested inline scalar product storage,
complementary to the homogeneous layout and typed-memory IR candidates.
No production compiler or ABI change. This is not an allocation, atomicity,
ownership, concurrency, pointer provenance, machine-code or backend refinement proof.

Run with Z3 and check the exact ordered output (five unsat, then three sat).
Any unknown, solver error or unexpected verdict is failure.

    z3 -smt2 formal/inline-product-v1/inline-product.smt2

The assumptions include positive extents and widths, checked mathematical
offset sums, child containment, and a half-open 32-bit byte address space.
The disjointness lemma additionally assumes disjoint parent intervals.
The alignment lemma assumes all three components are 8-byte aligned.
The store lemma assumes an exact-width interval write.

Local actual solver receipt: Z3 4.13.3.0, 5 UNSAT and 3 SAT.
Executed and read-back Git blob: 2ff2c1626890930d1a8e702ad6643641274de9fa.
SHA-256: 07a0e1769bcebc8300db7f6d67244053d0162c1e4aff81a77b3e56da43da5c72.

Future refinement: each compiler must show checked machine-width arithmetic,
allocation/lifetime/borrow evidence, target ABI alignment and exact emitted
load/store footprints. Do not treat this receipt as guest parity or authority
to elide bounds checks.

## Machine-width checked access

`checked-u32-access.smt2` models u32 base, relative offset and positive
width, with a 33-bit extent (up to 2^32) and 34-bit intermediate arithmetic.
Proves guarded subtraction is equivalent to interval containment, the
start fits u32, the widened end stays within allocation/address limits,
and checked narrowing and addition preserve the start. The exclusive end
may equal 2^32 and must not be narrowed. Four SAT controls include a valid
last-byte access, wrapped addition, unchecked subtraction and endpoint
truncation. This proves geometry only, not memory ownership or codegen.

Local actual Z3 4.13.3.0: 5 UNSAT, 4 SAT in order.
Git blob: d09b7ca59177752d897c8c089792e78e91e879f5.
SHA-256: 6d91b064496e4f1bf6b634cc036434b5b51c5a0c2f3b63f7a15eb0f294de66db.


## Owner-issued access permit and initialized logical length

`owner-logical-length-permit.smt2` models the physical scalar cell byte range
under an owner-issued typed access receipt. It binds the receipt to the current
logical length, operation epoch and exact allocated capacity. With a fixed
8-byte row stride and field interval, it proves: an admitted row is within
capacity; the complete scalar interval is inside the allocation; the 16 MiB
budget is respected; and changed owner length, operation epoch or physical
capacity cannot leave the receipt valid. SAT controls show an allocated but
uninitialized tail row, a stale receipt after logical length grows, a stale
receipt after another owner operation, and a permit paired with a different
physical capacity. This is an abstract invariant model, not a proof of the
C++ implementation or LLVM lowering.

Local actual Z3 4.13.3.0 execution: 5 UNSAT and 4 SAT, in order.
Verified Git blob: f14f095000627798d51e6eba08d0a9712caef3e0.
