import ctypes as C
import itertools
import sys

lib = C.CDLL(sys.argv[1])
i64 = C.c_int64
lib.math_wrapping.argtypes = [i64]*3
lib.math_wrapping.restype = i64
lib.math_checked.argtypes = [i64]*3+[C.POINTER(i64)]
lib.math_checked.restype = C.c_int
lo, hi = -(1<<63), (1<<63)-1
values = [lo,lo+1,-65536,-42,-1,0,1,42,65536,hi-1,hi]
count = failures = 0
for a,b,c in itertools.product(values, repeat=3):
    wrap = max(min(b,c), lo if a==lo else abs(a))
    for prior in (12345,lo,hi):
        out=i64(prior)
        ok=lib.math_checked(a,b,c,C.byref(out))
        assert ok == (a!=lo)
        assert out.value == (max(min(b,c),abs(a)) if ok else prior)
        assert lib.math_wrapping(a,b,c)==wrap
        count+=1
        failures+=not ok
    print(f'{a},{b},{c},{wrap},{str(a!=lo).lower()},{max(min(b,c),abs(a)) if a!=lo else 12345}')
assert (count,failures)==(3993,363)
print(f'cases={count} checked_failures={failures}',file=sys.stderr)
