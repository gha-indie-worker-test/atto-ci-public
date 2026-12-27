# Controller construction / binding audit (2026-11-29)

Motivation: Rust `let mut c = Controller::new(Capability::Dynamic);` in atto-debugger.rs at 732071c67cc5e1dc206b0a7d602b14dd854dc081. This is a synthetic local class fixture, not a port or exposure of the host debugger.

The existing individual contracts do not establish composition. The new candidate registry keeps every lane NOT_EXECUTED. Negative cases must first establish that the corresponding positive source profile works, then reject for the specified semantic reason, with no artifact. Do not turn unsupported syntax or a compiler crash into a borrow proof.

The binding/constant runner separately rejects malformed or empty registries, duplicate identities, abnormal exits, and substring-only diagnostic matches. Its unit tests are host harness tests, not Atto guest runs. Whole-token matching is a limited legacy stderr check, not a structured diagnostic provenance guarantee.

The native backend must additionally prove deterministic destruction, allocation provenance and no tracing/boxing introduced solely by aliases, inferred bindings or loans. The proposed class aliases remain an admission target; do not change parser policy to silently accept an unlowered form.
