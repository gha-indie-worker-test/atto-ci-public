# Two-reservation DATA admission induction

Model of two abstract message records, arbitrary legal frame sizes, mailbox byte and record quotas, serialized reserve/commit/rollback/receive/close operations and monotonic u64 serials. Admission copies a valid message into private pending storage; this is not guest ownership transfer. Validity and local-ticket identity are predicates. The invariant establishes unique live tickets, quota conservation and no pending reservation after closure. Commit preserves quota; rollback and receive reclaim one record and exact bytes. Close releases only pending credits. The induction covers arbitrary finite modeled traces with two abstract records; not arbitrary message count, FIFO order, concurrent linearization, allocator failure, authentication or production refinement. Forge close-discard is not the modeled close-drain policy.

Exact Git blob 0562c79c076b52073f00c2b8bc87ef106adea6f7 evaluated locally with libz3 4.13.3.0: 11 UNSAT obligations, four SAT weakened-guard witnesses, four SAT positive controls.

Run: `z3 formal/adt-two-reservation-induction-v1.smt2`.
