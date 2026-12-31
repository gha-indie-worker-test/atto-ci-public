# Heap32 borrow chain composition

The six UNSAT obligations negate the stated properties of two composed
admissible identity-forwarding edges over arbitrary 32-bit offsets, 64-bit
domains, epochs and bases. Identity and authority attenuation compose by
induction for a finite chain, **conditional on every edge establishing the
premises**. Five SAT controls show why offset or endpoint address equality
alone is insufficient, and why an intermediate authority attenuation or
clobber cannot be ignored.

This model does not prove allocation bounds, base authentication, absence
of hidden cleanup or event boundaries, physical register identity, exclusive
alias absence, or production actor lowering. ABI/location/safe flags are
premises, not untrusted program claims. No chain collapse is certified:
preserving individual calls may be required by tracing and scheduler
semantics. Do not reuse a raw offset across domains or epochs.

Run `z3 -smt2 formal/BorrowChainHeap32.smt2`; expected six unsat, five sat.
