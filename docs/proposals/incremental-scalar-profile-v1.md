# Incremental scalar profile v1

Draft companion to atto-common-source#492 and atto-platform-conformance#2386.
AI attribution OpenAI Codex.

A revision contains a canonical finite map of signed weights. Missing keys read as zero.
A branch starts from an immutable base. Evaluate changes against that revision and
publish only after the whole batch succeeds. Retain the prior root on conflict or
error. No mutable alias, authority or external effect is inherited by a simulation.

## Three-way replacement

For each key in the union, merge_side(base,left,right) returns 1 when both tips
agree or only the left differs, 2 when only the right differs, and 0 when both
changed differently. An unchanged key selects 1. Remove a selected zero.
This policy reconciles replacement values. Two independent event increments
require a separately declared event identity and deduplication policy.
After resolving all keys, check global invariants and revalidate the target
revision before a single atomic publication. Recompute derived values or apply
the difference from the actual target to the merged input.

## Arithmetic

join_delta_bounded takes old weights a,b and simultaneous changes da,db,
each in [-10000,10000]. It returns (a+da)(b+db) − ab or 300000001 outside
the input domain. Each product in the expanded delta is bounded by 100000000.
A subsequent operation must recheck its own inputs.

sum_step_bounded takes a total in ±10^9, a price in integer minor units in
±10^5 and a signed change in ±10^4. Return total + price × change when all
bounds including the output bound hold. Otherwise return 1000000001.
The temporary sum fits signed 32 bits. Evaluate consolidated price keys in
ascending order. Any rejected step aborts the batch even if later cancellation
would bring the total back into range. Classify this as a profile limit.
These scalar sentinels must become typed failures before consumers use the
values. They cannot be committed as data. Decimal rounding and generic
incremental function lowering remain separate obligations.
