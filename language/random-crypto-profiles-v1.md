# Randomness, cryptographic providers and FIPS profiles v1

Status: **PROPOSED / NOT EXECUTED**. Owner direction 2026-12-13: first-class state-of-the-art RNG and cryptography in core/alloc/std; FIPS support. API names, algorithm selections, profiles and implementation details below are proposals, not ratified syntax, backend support, or certification.

## Existing contract and migration

Extend [shared crypto policy](https://github.com/atto-lang/atto-common-source/blob/main/stdlib/std/crypto.atto), [envelope policy](https://github.com/atto-lang/atto-common-source/blob/main/stdlib/std/crypto_envelope.atto), and [secure allocation policy](https://github.com/atto-lang/atto-common-source/blob/main/stdlib/alloc/secure.atto). Preserve v1 algorithm IDs and envelope layout. These files expressly provide predicates/logical scrub, not actual cryptography or guaranteed zeroization. Reconcile [Java AEAD PR #1764](https://github.com/atto-lang/atto-source.java/pull/1764) before creating overlapping backend implementation work. Shared units belong in atto-common-source, backend adapters in atto-source.*, independent executable receipts in atto-platform-conformance.

## Layers and capability types

- core/random: allocation-free, OS-independent deterministic generators and typed RNG contracts. Version algorithms, seed encoding, counter widths and output byte order. No implicit entropy or allocation in core.
- alloc/secure: exclusive, noncopyable secret handles; provider-owned secret storage where possible. Do not advertise guaranteed wipe unless backend and optimization mode have verified non-elidable erasure and lifetime semantics. Prevent accidental formatting, serialization, logging, snapshots and cross-actor copying. Explicit authorized transfer where supported.
- std/random: unbiased integer ranges, floating uniform distributions with documented endpoints, shuffle, sample, normal and other distributions. Explicit seed and stable algorithm/version for reproducible tests. Candidate scalar PCG64-DXSM or xoshiro256** (benchmark and qualify before selecting default); counter-based Philox for parallel CPU/GPU and simulation. Map logical simulation IDs to independent streams, not physical thread scheduling; check counter exhaustion, do not promise disjointness without a defined construction. Fix version for golden vectors; distribution reproducibility separately qualified.
- std/crypto: use audited maintained providers; no bespoke cryptographic primitive implementation by default. Separate SecureRandom and SimulationRandom nominal types, no conversion of the latter to the former, no guest-provided production entropy seeds. Entropy failure is typed and fails closed; no timestamp, process ID, deterministic simulation state or weak PRNG fallback. Handle partial reads, provider readiness, concurrent calls, fork/restore and hot-upgrade safely. Test entropy injection confined to an explicitly non-production test provider.
- Preserve explicit suspension coloring and mandatory error handling. Entropy/provider calls that can wait must expose the existing suspension effect; allocation-free deterministic operations need not suspend. No hidden blocking of actor carriers. Apply existing capability and tenant boundaries, bounded resource accounting and cancellation cleanup.

## Algorithm portfolio

General profile: AES-256-GCM, ChaCha20-Poly1305, SHA-256/384/512 and SHA-3, HMAC, HKDF, Argon2id for password hashing, X25519 and Ed25519 where supported, vetted TLS 1.3 integration. For legacy interoperability, isolate PBKDF2 with policy-specific work factors (do not silently repurpose existing v1 SCRAM limits as a password-storage default). New encryption APIs default to authenticated encryption, enforce per-key nonce uniqueness and usage limits, authenticate before releasing plaintext, and use uniform authentication errors. Preserve bounded v1 envelope compatibility; new formats must be separately versioned. No raw unauthenticated encryption default. Legacy algorithms only behind explicitly scoped compatibility policy.

Post-quantum profile: ML-KEM (FIPS 203, candidate default ML-KEM-768), ML-DSA (FIPS 204) and SLH-DSA (FIPS 205) using maintained providers, versioned public encodings and standardized protocol integration. No custom hybrid construction. Distinguish KEMs from bulk encryption. Track final NIST migration guidance and provider capabilities; unsupported algorithms return typed errors.

## FIPS-required profile

FIPS 140-3 validates a particular cryptographic module and its approved operating environments/services; algorithm selection, passing KATs, or a provider claiming compatibility alone does not validate AttoLang. Require independently checked CMVP certificate, module identity/version, platform/configuration and security policy, approved mode/service indicator, applicable certificate status, and provider self-test success. Fail closed when required approved services cannot be established; no silent fallback, mode downgrade, or reconfiguration by guest code. Non-approved algorithms such as ChaCha20-Poly1305 and Argon2id are not available as approved services in this profile. Report runtime provider identity and policy without secret material. A FIPS-capable build and a verified approved deployment are different claims.

Secure RNG qualification: NIST SP 800-90A Rev.1 DRBG, 800-90B entropy sources, 800-90C RBG constructions (final 2025-09-25); track revisions and applicable CMVP transition guidance. Delegate DRBG initialization/reseed/health checks to appropriate vetted provider, obey its limits and approved boundary. Do not infer entropy quality from statistical tests.

## Target/provider qualification

Native LLVM, Forge, Cranelift, Rust and Atto self-hosted: vetted native provider/OS adapters; assess validated provider configurations independently. Java/realtime Java: vetted JCA provider and native-image-specific evidence. .NET: supported platform provider and Native AOT evidence. Wasm/JS: host Web Crypto/secure random or qualified provider bridge; unsupported functionality fails closed, browser presence is not FIPS evidence. Embedded/realtime: explicitly qualify entropy/TRNG, provider, failure and latency behavior; no hard-real-time promises for entropy or crypto operations absent measured bounds. HDL/FPGA/ASIC require hardware-specific evidence. Each profile can declare unsupported capabilities; no synthetic success.

## Acceptance and formal verification plan

1. Deterministic golden vectors across backends, including seed/counter edge cases, unbiased range mapping proof, empty/invalid ranges, stream allocation and schedule-independent parallel replay. Statistical qualification (TestU01/PractRand or equivalent) is supplementary and not a cryptographic proof.
2. Production secure RNG: verified provider selection and failure tests (unavailable entropy, partial fill, denied capability, failed self-test, reseed failure, snapshot/fork/restore). No success or exposed partial secret on failure. Cross-actor concurrent stress and cancellation tests.
3. AEAD/hash/KDF/signature/KEM known-answer vectors from NIST ACVP/CAVP and applicable RFCs; independent differential tests, malformed inputs, changed ciphertext/tag/AAD, nonce lifecycle, resource ceilings, provider absence and FIPS-policy rejection. No plaintext on failed authentication. Distinguish host-only and actual guest execution.
4. Model provider admission, secret lifetime and nonce lifecycle as finite state machines with invariants: approved-required success implies approved service and admitted provider; failure never downgrades policy; revoked/closed key handles cannot be used; no nonce reuse under one admitted key; no plaintext publication before successful authentication. Include concurrency, cancellation, restore and hot reload in model scope. Model proof is not primitive cryptanalysis or runtime proof.
5. Verify real compiled guest executions (including AOT configurations), compiler/stdlib/provider version and artifact identity, positive and negative controls and exact test receipts. Side-channel review and timing testing; statistical timing tests do not prove constant-time behavior. Preserve per-capability NOT_EXECUTED/UNSUPPORTED/PASS/FAIL; no FIPS claim based on fixture tests.
6. Security review, dependency inventory/SBOM, provider update and deprecation plan; pin implementation versions and keep release policy independent of the user-facing API.

References:
- https://csrc.nist.gov/pubs/fips/140-3/final
- https://csrc.nist.gov/pubs/sp/800/90/a/r1/final
- https://csrc.nist.gov/pubs/sp/800/90/b/final
- https://csrc.nist.gov/pubs/sp/800/90/c/final
- https://csrc.nist.gov/pubs/fips/203/final
- https://csrc.nist.gov/pubs/fips/204/final
- https://csrc.nist.gov/pubs/fips/205/final
- https://www.rfc-editor.org/rfc/rfc8439
- https://www.rfc-editor.org/rfc/rfc9106
- https://random123.com/

All implementation and formal/executable validation remains pending. This proposal does not alter existing grammar, ABI, or provider permissions.
