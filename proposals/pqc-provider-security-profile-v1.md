# Candidate post-quantum security profile and provider contract, v1

Status: proposal. Does not assert existing support, introduce a new handshake, or approve deployment.

## Policy and trusted boundary

Remote application actor ingress follows the receive-only contract proposed in #546. A locally selected effective policy must be recognized and supported; negotiation must not weaken it. A strict hybrid profile requires both classical and post-quantum key establishment and authentication. A post_quantum profile requires post-quantum key establishment and authentication. Exact standardized protocol suites, peer identity provisioning and provider versions require separate qualification; these profile names do not define a wire protocol. Early data is disabled for actor admission. Unknown or unavailable profiles reject; no implicit legacy fallback.

Use established cryptographic implementations, not language-specific primitives. A provider capability declaration is descriptive, not proof of qualification. The trusted runtime verifies peer identity and transcript binding and obtains opaque session evidence tied to the local policy, provider, peer and connection. Application code and remote inputs cannot construct this evidence. No unauthenticated peer flags can satisfy policy.

## Admission and lifecycle

Authorization is scoped to the authenticated peer, actor target, generation, receive contract and policy epoch. Check capability validity, request freshness and current context at one atomic admission boundary; reject before mailbox admission or user code. A policy change, revocation or generation advance invalidates stale authorization evidence. A successful admission consumes the corresponding replay identity before releasing the boundary. Replay history must not be evicted while its identity could still be admitted; bounded resources fail closed. No delivery or exactly-once effect guarantee follows.

Generation and policy epoch counters are unsigned 64-bit and never wrap. Successful advancement strictly increases the counter. Exhaustion returns an explicit terminal advancement error, never reuses the old value as a new identity. Restart and recovery require separately qualified durable uniqueness; otherwise remote admission is disabled. Revocation is permanent for a capability identity; regrant requires a distinct identity and separately specified lifecycle.

## Secret ownership and provider interface

Candidate semantic operations (names illustrative): query provider capability; establish authenticated session under an effective policy; verify peer and transcript; close session; rotate credentials. Return typed failures for unsupported suite, failed authentication, denied authority, stale context, exhaustion and provider failure. No raw secret extraction is required by the ordinary actor API.

Private keys and session keys use opaque non-copyable handles. Explicitly qualified provider-internal operations may access key material; default debug, serialization, crash reports and actor transfer must not reveal it. Ownership, destruction, FFI and target-specific zeroization guarantees need separate compiler/runtime qualification. Never claim physical erasure on targets that cannot enforce it.

## Qualification and backend parity

Every backend reports unsupported or unqualified until evidence exists for the exact target, compiler/runtime commit, provider version and build configuration. Shared policy reference replay is host-only, not compiler qualification. Each qualified backend must execute real positive admission and negative cases for missing/invalid evidence, downgrade, revocation, replay, stale generation/epoch, exhaustion, malformed input and resource limits. Validate actual cryptographic providers with standardized known-answer and interoperability tests and target-specific key lifetime, entropy, side-channel and failure tests. Require concurrency refinement against the atomic boundary and crash/restart qualification before claiming those properties. Do not weaken policy on browser or embedded targets.

Initial target matrix: Java JVM and Native Image, LLVM, Forge, .NET Native AOT, Rust, JavaScript, WASM, Cranelift, Wasmtime, HDL and embedded. All unqualified by this proposal. The shared abstract predicate, bounded lifecycle and machine-width SMT obligations live in atto-platform-conformance#1461. No cryptographic protocol theorem or production implementation follows from their success.

## Standards and library adoption (candidate, not deployment approval)

* FIPS 203 (ML-KEM), 204 (ML-DSA), and 205 (SLH-DSA) are distinct key-establishment and signature standards. Qualify the standardized parameter sets independently, using pinned official NIST vectors and provider interoperability evidence. KEM output is not application ciphertext; use a reviewed protocol and authenticated symmetric encryption.
* RFC 10024 (August 2026) defines TLS 1.3 hybrid key agreement groups, including X25519MLKEM768. A hybrid negotiated group alone is **not** evidence of post-quantum peer authentication. Record key-establishment and authentication qualification independently; a TLS session with classical-only authentication does not meet the strict hybrid or post_quantum actor-admission profiles above. Use established protocol implementations; do not design a new handshake or signature combiner.
* Keep the portable public `std.crypto` namespace and source-owned policy aligned with atto-source.java#1764 and atto-source.java#1367. The existing AEAD/HKDF work is complementary, not evidence of PQ support. Proposed provider capabilities include KEM, signatures, AEAD, hashes/XOFs, KDF, secure entropy and opaque key lifecycle. Core remains freestanding; alloc owns qualified secret-buffer lifetime; hosted provider access is an explicit capability. Do not promise identical provider implementations or new namespace syntax.
* Record separate evidence for algorithm support, actual negotiated protocol, authentication, provider/version/build, target and qualification. Distinguish implementing a FIPS algorithm from holding a valid FIPS 140 module validation for the relevant configuration. Do not claim either from an algorithm name or host-model run. Track FN-DSA and HQC through NIST standardization; no production defaults based on draft algorithms.
* Separate confidentiality migration from authentication/signing migration: inventory distributed actor transport, TLS, package/build signatures, signed hot-loading artifacts, agent identities, credential storage and durable encrypted data. Legacy compatibility must be explicit and must not weaken the strict actor profile. No implicit fallback on browser, embedded, HDL or other constrained targets.

### Additional acceptance gates

| Gate | Required evidence |
| --- | --- |
| Standards | Official KATs for each admitted parameter set, independent interoperable provider results, malformed-input and rejection behavior |
| Protocol | Actual negotiated group and separately verified peer-authentication algorithm; reject insufficient, unavailable or unknown profiles |
| Secret lifetime | Non-copy/non-serialize/no-log checks; target-specific destruction and cancellation evidence; no blanket zeroization claim |
| Provider failure | Entropy or provider unavailable, policy mismatch, resource budget exhaustion and invalid input fail closed |
| Artifact trust | Authenticated version/identity, key rotation and revocation; separately reviewed package/hot-load trust policy |
| Backend parity | Exact-head guest execution, provider configuration and target-specific positive/negative receipts; unsupported and not-executed remain distinct |

References: https://csrc.nist.gov/pubs/fips/203/final ; https://csrc.nist.gov/pubs/fips/204/final ; https://csrc.nist.gov/pubs/fips/205/final ; https://datatracker.ietf.org/doc/rfc10024 ; https://csrc.nist.gov/projects/post-quantum-cryptography .

### Exact-suite qualification (additional candidate gate)

A qualified KEM and a qualified signature scheme do not imply their Cartesian product is qualified for a protocol. Require an explicit reviewed tuple binding target, provider identity/version/build, protocol/version, negotiated key-establishment suite and peer-authentication scheme, plus the effective local policy. The trusted session evidence must be bound to the actual connection and reviewed tuple. Reject mixed, unknown or stale tuples before application admission. For the strict hybrid profile, require both hybrid key establishment and hybrid authentication; for post_quantum require PQ components in both. This does not define a handshake or approve any real suite. The finite synthetic suite-pair model in atto-platform-conformance#1461 adds a negative control for independent-list admission; it does not replace target or actual protocol qualification.
