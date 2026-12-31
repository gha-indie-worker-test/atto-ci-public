# Comprehension collection extensions

PROPOSAL ONLY; depends on #861. No compiler execution.

Map candidate: `{key => value for x in source if predicate}`. Preserve existing Entry and Record grammar. Evaluate key then value exactly once per accepted item; use existing Map equality and dynamic duplicate-key replacement semantics, with ownership-safe displaced-value cleanup. Do not silently change iteration order or hashing requirements.

Set candidate: `{projection for x in source}` only if existing Set type and brace grammar permit unambiguous admission. Duplicate values use existing equality and ownership-safe disposal. Do not change empty-brace inference.

Lazy candidate: `(projection for x in source)` only after checking tuple/grouping grammar. Pull on demand, no eager collection, bounded retained state, explicit lifetime capture and exactly-once cleanup on early close. No implicit task, parallelism or suspension. Infinite lazy sources may be valid; eager materialization requires the separate finite-source contract.

Acceptance: paired grammar controls, duplicate keys/values, side-effect order, borrowed captures, early close, partial failure and actual guest execution. All profiles NOT_EXECUTED. No change to normative grammar or Mini requirements.
