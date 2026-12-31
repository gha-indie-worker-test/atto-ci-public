# Inline cleanup publication and accounting reference

A serial atomic abstraction of bounded typed-capture cleanup records.
It separates reservation/build/rollback from publication, and popping a
record from completing its handler. An in-flight final handler cannot be
mistaken for an empty/drained stack. Fatal failure quarantines the record
stack rather than certifying successful retirement.

Nine UNSAT safety obligations and five SAT witnesses/negative controls.
Capacity and capture quota are arbitrary finite integers; committed count
is monotone until sealing, no new registration after seal. The model does
not prove capture identities, destructor order (separate prefix proof),
actual Rust refinement, concurrent scheduler behavior, liveness, or
physical stack placement. No compiler backend promotion.
