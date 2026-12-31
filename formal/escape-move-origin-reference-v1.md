# Explicit move origin refinement (bounded reference)

A checked owner move transfers identity, not an allocation. Model concrete
slots as either empty or containing an allocation identity. The abstract
tracker contains at most one known slot/identity pair. Direct construction
installs a new identity, scalar literals preserve the pair, and unmodeled
effects forget it. A valid move empties the source and writes its identity
into the target. If the source pair was known, replace it with the target
pair; otherwise forget all evidence. Invalid moves terminate the trace.

Inductively the known pair, if present, agrees with the concrete slot.
This follows from the exact source/target substitution on a checked move,
and from clearing the map for unmodeled effects. It is conditional on the
compiler's move/type/slot checks and is not a compiler refinement theorem.

Run node formal/escape-move-origin-reference-v1.mjs. All length-six traces
over nine operations are explored. The mutant retains stale source identity
after a move; the invariant catches it. No alias, copy, CFG, placement or
complete escape-graph claim.
