# Shared conditional-return selector corpus

The deterministic generator covers 314 positive scalar source cases and four diagnostic rejection cases (empty, duplicate, mixed scalar type, 65 entries). It includes every list length 1..64, unsorted lists, mixed signs, signed endpoints, explicit zero and nonzero rejection. Expected returns are decimal strings, not JSON floating-point numbers. Locally executed Node 22.16.0 corpus self-test independently reparses source literals and checks all oracle values and list-length coverage. This is host-only corpus validation, not backend execution.

Run the existing real compiler adapters with the optional --selectors flag:
- node conformance/run-conditional-return-boundaries.mjs js /path/to/program-v2.mjs --selectors
- node conformance/run-conditional-return-boundaries.mjs rust_wasm /path/to/attoc --selectors

Every accepted case must execute the emitted guest and match its exact BigInt value; rejected cases must produce diagnostics, and the native CLI must not produce an output artifact. No backend receipt is implied by adding the corpus or running its host-only self-test. Record the compiler revision, actual execution result and corpus blob when qualifying a backend.
