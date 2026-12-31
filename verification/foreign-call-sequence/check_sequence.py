import ctypes as c
import sys

lib = c.CDLL(sys.argv[1])
lib.run_sequence.argtypes = [c.c_int64] * 3
lib.run_sequence.restype = c.c_int
lib.sequence_output.restype = c.c_int64
lib.sequence_trace.restype = c.c_uint
lo, hi = -(1 << 63), (1 << 63) - 1
values = [lo, lo + 1, -65536, -42, -1, 0, 1, 42, 65536, hi - 1, hi]
count = fail = early = late = 0
for a in values:
    for b in values:
        for p in (lo, 12345, hi):
            ok = abs(a) <= hi and abs(b) <= hi
            expected = max(abs(a), abs(b)) if ok else p
            trace = 1 if abs(a) > hi else 12
            got = (lib.run_sequence(a, b, p), lib.sequence_output(), lib.sequence_trace())
            if got != (int(ok), expected, trace):
                raise AssertionError((a, b, p, got))
            print(a, b, p, int(ok), expected, trace, sep=',')
            count += 1
            if not ok:
                fail += 1
                if a == lo:
                    early += 1
                else:
                    late += 1
print(f'cases={count} failures={fail} early={early} late={late}', file=sys.stderr)
