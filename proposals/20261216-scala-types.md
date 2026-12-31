# Scala static abstractions

Proposed, not ratified. Tracks #878; coordinate #866–869.

Opaque types preserve representation but prohibit implicit conversion outside defining scope. Union elimination is exhaustive; intersection requires all constituent contracts. Contextual instances must resolve uniquely and preserve effects. Extensions are imported and statically dispatched. Higher-kinded and match types require bounded normalization; dependent identities cannot be forged. Derivation and hygienic typed macros operate on validated types; equality requires declared compatibility.

Qualification: positive and negative executable cases, stable diagnostics, target matrix, formal obligations and exact-head receipts. Preserve existing syntax until reviewed. NOT_EXECUTED.
