# Checked-new partial source fixtures

Run `node fixtures/checked-new-partial-v1/run.mjs /absolute/path/to/attoc` with
a Rust compiler containing the restricted straight-line origin feature
(atto-source.rs #1473). Five real source programs must compile, run to 42,
and pass independent diagnostic hash/graph checks. The scalar gap preserves
the origin; a nested lexical block is a conservative barrier. The empty
inventory is still partial. The counts are profile-specific, not canonical
allocation counts or a claim of other backend parity. A backend may provide
more coverage only in a separately versioned adapter with its own oracle.

Moved-owner return fixtures require Rust #1475: a chain of checked moves preserves one allocation identity and RETURN evidence; a nested block before the final move invalidates the evidence, not execution. Both guests return 42. No direct field-write permission is implied.
