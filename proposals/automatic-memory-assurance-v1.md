# Automatic zero-GC memory and copy assurance

Status: DRAFT reconciliation register; NOT_EXECUTED. Existing normative contracts remain authoritative. Tracks #958.

Safe ordinary programs must not require manual allocation/free. Full guest AOT; no tracing collector or GC thread. Compiler inserts cleanup at ownership endpoints including branch joins, partial initialization, cancellation and suspension. Exclusive mutable loans exclude overlapping readers/writers; immutable loans permit multiple readers. Proposed copy! shallow sharing must freeze shared reachable mutable storage for the loan duration; copy!! independent mutable graph, with explicit rejection of nonduplicable resources and defined cycle/identity policy. Do not ratify syntax until reconciliation with #949/#951 and legacy #59/#67/#78/#80. Tests: nested slices/maps, mutation while shared rejected, deep-copy independence, use after move rejected, exact-once drops, actor retirement, FFI ownership and allocation failure. Cycles must be rejected or explicitly managed without tracing; no universal leak-freedom claim.

## Qualification gate
Map each obligation to canonical clauses and exact competing diffs, preserve unique legacy work, and resolve discrepancies before ratification. Add positive and negative executable guest fixtures, formal models where applicable, and exact-head evidence for every Tier-1 backend. No backend certification or implementation claim. Full AOT, zero guest GC, actor isolation and stackless continuations are invariant. AI attribution: OpenAI GPT-6.2 Sol.
