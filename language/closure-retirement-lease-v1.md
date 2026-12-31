# Closure lifetime lease model — bounded reference

Child of closure placement u32 v1. Model two actor-private slots, generations 1–3 without wrap, at most two outstanding leases, allocation, lease acquisition/release, cancellation and retirement. Retirement closes admission immediately, delays destruction until the last existing lease is released, and prevents reuse while retiring. Exhausted identities fail closed. The model checks all reachable states and transitions against local accounting invariants and an enumerated access-admission oracle. This models linearized operations only: does not prove physical concurrent allocator, actor incarnation reuse, actual loan liveness, compiler lowering, or code generation.

V8 execution before commit: `{"states":361,"transitions":1482,"accessChecks":11552,"admissions":228,"retireWaits":228,"exhausted":38,"rejected":{"foreign":228,"stale":684,"retiring":114,"prematureDrop":456}}`.

Run: `node formal/check-closure-retirement-lease-v1.mjs`.
