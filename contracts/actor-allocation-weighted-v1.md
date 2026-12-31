# Weighted actor allocation reference v1

This is a sequential abstract contract, not an implementation, race, or native allocation proof. Weights are positive integers for ledger operations; the word guard also admits zero. A retired actor has no charge. Model: two actors, heap and mailbox categories, plus a runtime-owned shared pool. Nonnegative per-actor and global totals obey their caps.

## Arbitrary-weight invariant argument

For an admitted state let actor total A and global total G satisfy 0 <= A <= C and 0 <= G <= R. Reserve w > 0 only when w <= C-A and w <= R-G. Both subtractions are representable for nonnegative signed-64 caps; the inequalities imply A+w <= C and G+w <= R, so both sums are also representable. Refund only when the exact category charge is >= w; subtracting w preserves nonnegativity and cannot increase either total. Retirement atomically subtracts the sum of that actor's charges and zeros its categories; its peer and shared pool are unchanged. A shared reserve checks only global remaining quota, and a shared refund checks its category. Denial leaves state identical. These local preservation statements give the invariant for arbitrary finite sequential traces by induction from an admitted initial state. This argument assumes exact atomic transitions and valid starting counters, and does not prove a particular runtime implements them. Concurrent admission and provenance of refunds require additional obligations.

## Executed bounded check

Independent candidate-state oracle versus subtraction-based admission over all valid states for actor caps 0–4, runtime caps 0–6, weights 1–5, both actors, both categories and shared pool; plus signed-64 BigInt boundary combinations.

```json
{"wordCases":729,"wrapWitnesses":56,"states":3432,"edges":178464,"denied":149218,"retirements":5478,"mutants":{"splitCap":1752,"unitCharge":2516,"peerRetire":2006,"partialReject":61080}}
```

Run `node formal/WeightedActorAllocationReference.mjs`. Mutant counts are differences, not additional successful production tests. A wrapped signed sum is deliberately checked as a bad admission variant. The BigInt word guard is exact arithmetic, not an executed machine-code or SMT proof. All backend runtime, guest, AOT and concurrency correspondence is NOT_EXECUTED.
