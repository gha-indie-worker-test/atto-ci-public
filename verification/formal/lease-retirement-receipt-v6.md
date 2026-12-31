# Immutable receipt generation induction v6

Motivated by merged LLVM #1610 and Forge #687, which remove the mutable
owner field write during acknowledgement. Both fixed headers are blob
6a228a00053ddabd61117df233911e9620821afd. Two fixed live ledger identities,
one slot each, one retained immutable receipt. Model assumes serialized
per-ledger transitions, authenticated issuance, no concurrent move or
destruction, and the ledger outlives its receipts. Other legitimate
settlements abstractly stand for current valid receipts. Generation is
mathematical integer bounded to unsigned 64-bit max; no wrap is allowed.
Inductive safety has no bound on transition count. Ten UNSAT safety
queries and five SAT positive/guard-removal controls executed locally
with libz3, exact proof blob b25e73e32e0de69a5321c84a827efb0adfcb977a.

This proves the abstract identity and generation invariants, not C++
memory ordering, compiler refinement, arbitrary object lifetimes or
physical reclamation. In particular, address reuse after destruction of
a ledger is outside the supported lifetime contract. Race regression
and sanitizer runs are separate evidence. All guest execution remains
NOT_EXECUTED.
