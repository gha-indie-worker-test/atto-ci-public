# Machine-width reservation accounting v4 (candidate)

Two independent one-shot reservations use 64-bit bitvectors. The positive
reservation sizes and the aggregate budget are limited to signed 64-bit max.
A 65-bit widened invariant compares the exact sum of charged reservations
with the ledger; subtraction-based admission avoids wrap and over-budget
charges. A refund requires successful scrub, and failed scrub is a stutter.
The lifetime layer must authorize scrub; this model does not prove that layer.

The eight safety queries are UNSAT and four controls SAT. The local tested
Git blob is 50e8de66bbcf6d7b13d9b66eea7e2057f47aab73. The combined solver gate checks all three models.
No proof of parallel linearization, allocator partial failure, dynamic
reservation creation, or backend implementation refinement is implied.
