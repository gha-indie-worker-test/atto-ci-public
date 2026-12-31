# Guarded sequential stack candidate layout (reference proof)

Companion to Forge #798 and Java #3185. This is a candidate arithmetic
contract, not source analysis, lifetime verification, physical frame ABI,
or allocation-placement authorization. Assume unsigned 64-bit arithmetic,
positive payload, a frame base aligned to 64 bytes, alignments that are
powers of two from 1 through 64, and a fixed sequential candidate order.

Let B be budget and U be the previous used endpoint, with 0 <= U <= B.
R = B - U, m = a - 1, p = (a - (U & m)) & m and
s = (size + m) & ~m. Require size <= UINT64_MAX - m before rounding;
require p <= R and s <= R - p before admitting. Reject without
changing U if any guard fails. The admitted next endpoint is U+p+s.

The word obligations establish modular alignment, rounded-slot containment
and positive slot size, bounded padding, exact modular remaining-budget
update, and the modeled rejection transition. The integer budget lemma
establishes U <= U+p <= U+p+s <= B <= UINT64_MAX. The bridge is explicit:
unsigned operands represent nonnegative integers, the subtraction guards
ensure no modular underflow, and the budget lemma ensures no addition wrap.
Together these yield the sequential non-overlap and budget invariant by
induction on the number of admitted slots, starting at U=0. This written
bridge and induction are not separately mechanized compiler refinement.

Run both SMT-LIB files with Z3. Require exactly 35 UNSAT followed by one
SAT for the word file and one UNSAT for the integer file. The SAT negative
control exhibits the previous 72-byte accounting error. Unknown or
timeout is not a pass.

Java may reuse disjoint lifetimes and round the enclosing object rather
than every slot; no requirement of identical target layout. Backends
must separately establish base alignment, slot order, lifetime and physical
ABI compatibility before relying on the result. Zero escape bits alone do
not prove any of those conditions.
