# Restricted straight-line allocation origin model

A known origin pairs a checked local slot with a snapshot-local allocation
site. The concrete slot may be rebound by arbitrary unmodeled effects. Only
a direct new installs a fresh origin; pure scalar literal operations preserve
it; all other statements forget it. A store can use a known origin only for
the same slot. The evidence is a MAY retention witness, never completeness
or storage authorization.

Induction over the statement list: the empty origin is trivially consistent;
a direct new installs the actual slot identity; a scalar operation preserves
the slot; forgetting cannot introduce an incorrect claim. A store therefore
uses an unchanged observed holder identity when the invariant holds. This
assumes the typed classifier accurately identifies the allowed scalar effects
and matches allocation sites uniquely. It is not a proof of that classifier,
nested CFG refinement or compiler extraction.

The bounded model checks all length-seven traces over two owner slots and
seven operations. A stale-origin mutant deliberately fails to clear the map
at a barrier. Concrete slot updates are modeled separately; absent abstract
evidence is permitted. Run with Node.