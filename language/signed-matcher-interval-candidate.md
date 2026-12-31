# Signed comparison matcher refinement candidate

Status: reference verification only. The closed equality-only production profile is unchanged.

Proposed next closed predicate slice (not general callable admission):

```atto
const Pattern negative = match |x| -> x < 0;
const Pattern small = match |x| -> x >= 1 && x <= 10;
```

The subject is one lexical signed i64; comparison operands are exact literal endpoints. No capture, call, conversion, arithmetic, allocation or implicit dynamic type coercion. Lower comparisons and a two-bound conjunction to widened closed intervals; do not compute strict endpoints in i64. Empty intervals are statically unreachable. Complement and union are proof concepts only until separately admitted. Ordinary disjoint matching must reject overlapping guaranteed intervals, including singleton intersections, and must not infer coverage from an opaque or guarded predicate. Unknown effects, suspension, borrow escape and general matcher instances remain outside this profile.

The QF_BV proof checks exact signed comparison/interval equivalence, strict and closed conjunctions, both empty extrema, type gating and weakened controls. It does not establish production compiler implementation, source grammar ratification, native stack bounds, or general matcher lifetime safety.
