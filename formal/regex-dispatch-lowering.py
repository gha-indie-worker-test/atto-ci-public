"""Local arithmetic obligations for bounded scalar dispatch, not compiler equivalence."""
from z3 import And, If, Ints, Or, Solver, Sum, unsat


def prove(domain, violation):
    s = Solver()
    s.set(timeout=10000)
    s.add(domain, violation)
    outcome = s.check()
    if outcome != unsat:
        raise RuntimeError(f"dispatch proof failed or incomplete: {outcome}")


# A row offset and every final byte of an i32 transition fit the LLVM
# signed offset. Splitting at the surrogate gap may add one column.
q, states, col, width = Ints("q states col width")
valid = And(0 <= q, q < states, states <= 512, 0 <= col, col < width,
            width > 0, states * width <= 16384 + 512)
offset = q * width + col
prove(valid, Or(offset < 0, offset >= states * width,
                4 * offset + 3 >= 2**31))
# A threshold selection chooses exactly one side, including both endpoints.
cp, lo, hi = Ints("cp lo hi")
prove(And(0 <= lo, lo <= hi, hi < 0x10ffff, lo <= cp, cp <= 0x10ffff),
      If(cp <= hi, Or(cp < lo, cp > hi), cp < hi + 1))
# The Forge four-register block is a dot product with one selected lane.
# Every intermediate sum stays representable in a signed i64.
values = Ints("v0 v1 v2 v3")
domain = And(col >= 0, col < 16384 + 512,
             *(And(0 <= v, v < 2**31) for v in values))
lane = col % 4
prove(domain, Or(4 * (col / 4) + lane != col, lane < 0, lane > 3))
terms = [If(lane == i, v, 0) for i, v in enumerate(values)]
for i in range(4):
    subtotal = Sum(terms[:i+1])
    prove(domain, Or(subtotal < 0, subtotal >= 2**31,
                     And(lane == i, Sum(terms) != values[i])))
print("LLVM offsets, interval split and Forge selection obligations: UNSAT")
