"""Arithmetic checks for the 19-digit Wasm decimal emitter. Requires z3-solver."""
from z3 import And, BitVec, BitVecVal, If, Int, Or, Solver, UGE, UGT, unsat


def prove(*violations):
    solver = Solver()
    solver.set(timeout=15000)
    solver.add(Or(*violations))
    status = solver.check()
    if status != unsat:
        raise RuntimeError(f"decimal proof failed or incomplete: {status}")


# Signed comparison followed by modular subtraction, just as emitted.
n = BitVec("n", 64)
sign = n < 0
mag = If(sign, -n, n)
prove(UGT(mag, BitVecVal(1 << 63, 64)),
      (mag == 0) != (n == 0),
      (mag == BitVecVal(1 << 63, 64)) != (n == BitVecVal(1 << 63, 64)),
      If(sign, -mag, mag) != n)
# Non-leading digits are emitted iff the magnitude is at least the divisor.
# The final position is unconditional, so zero is represented once.
m = Int("m")
# Invariant at the start of a position d: the decimal prefix already
# emitted has numeric value floor(m / (10*d)). Initially 10*d = 10^19
# exceeds every possible magnitude. After the final position d=1, it is m.
domain = And(m >= 0, m <= 2 ** 63)
prove(And(domain, m / 10**19 != 0))
for power in range(18, -1, -1):
    divisor = 10 ** power
    if not 0 < divisor < 2 ** 63:
        raise ValueError(divisor)
    if power:
        prove(UGE(mag, BitVecVal(divisor, 64)) !=
              UGT(mag, BitVecVal(divisor - 1, 64)))
    before = m / (10 * divisor)
    digit = (m / divisor) % 10
    active = (m >= divisor) if power else True
    after = If(active, 10 * before + digit, before)
    prove(And(domain, Or(after != m / divisor, digit < 0, digit > 9,
                         And(m >= divisor, before == 0, digit == 0))))
print("signed magnitude, 18 unsigned thresholds, initial and 19 prefix steps: UNSAT")
