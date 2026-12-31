# Bounded tagged Boolean network verification

Scope: strict adjacent compare/exchange with Boolean keys and original position tags. This is a reference network, not a full compiler refinement proof.

## Executed results

Z3 4.13.3.0, local libz3:
- `boolean-tagged-network.smt2`, Git blob `8d376a65980b1e1f0accf382e5122d301ccfb57c`: ascending and descending order and adjacent equal-key tag order UNSAT in each direction. Sortedness makes equal keys contiguous, so adjacent tag order implies whole equal-key group order. The two direct global duplicate-tag queries returned UNKNOWN (10-second solver timeout each). Both deliberate equal-key inversion controls were SAT. Exact output: unsat, unsat, unknown, sat, unsat, unsat, unknown, sat.
- `boolean-swap-injective.smt2`, blob `11e208356d403b3b16af25cdbdfa2ef6ded97b4f`: conditional swap involution, injectivity, and untouched-slot frame UNSAT, one-sided overwrite control SAT. A conditional swap is a bijection and its composition with prior bijections preserves permutation; the network starts from identity. This is a compositional argument, not a claim that the two monolithic SMT queries returned UNSAT.

Independent local Python enumeration checked 262140 input/direction worlds and 27787256 compare-exchanges over every Boolean sequence of length 1..16. Compared the entire tagged output against Python's stable sorting oracle (descending uses reverse=True, preserving equal-key order).

Replay enumeration:

```python
import itertools
worlds = pairs = 0
for n in range(1, 17):
    for keys in itertools.product((False, True), repeat=n):
        for desc in (False, True):
            a = list(zip(keys, range(n)))
            for p in range(1, n):
                for j in range(n-p):
                    if (a[j][0] < a[j+1][0]) if desc else (a[j][0] > a[j+1][0]):
                        a[j], a[j+1] = a[j+1], a[j]
            assert a == sorted(zip(keys, range(n)), key=lambda x: x[0], reverse=desc)
            worlds += 1
            pairs += n*(n-1)//2
assert (worlds, pairs) == (262140, 27787256)
```

No production representation, storage ownership, exception behavior, arbitrary comparator law, or unbounded sorter correctness is established here.
