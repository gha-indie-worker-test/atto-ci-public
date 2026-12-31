# Security-sensitive types and information flow v1

Status: **OWNER-APPROVED DESIGN DIRECTION / NOT IMPLEMENTED OR EXECUTED** (2026-12-13). The owner approved the named types and six safety requirements. This document proposes precise semantics and acceptance tests, not new keyword syntax or an executable guarantee. Companion: [random-crypto-profiles-v1](random-crypto-profiles-v1.md). Preserve the existing ownership, actor state, host permissions, effect and failure contracts.

## Nominal types and rights

| Type | Required boundary |
| --- | --- |
| SimulationRandom | Explicitly seeded deterministic RNG; not a SecureRandom, never accepted as a production key-generation source. |
| SecureRandom | Opaque host-admitted entropy/provider capability; no public construction, seed injection, serialization, structural cast or arbitrary subclass. |
| Secret<T> | Affine owned secret container; T must have a verified secret-safe representation and destructor; no general Copy/Clone, Show, Serializable or ordinary reflection. |
| SecretBytes | Secret byte region; bounded size, exclusive lifetime, provider-owned storage preferred; no implicit conversion to ordinary bytes. |
| EncryptionKey<A> | Opaque affine key handle scoped to algorithm A, permitted operations, tenant, provider and key generation. |
| SigningKey<A> | Distinct from encryption keys, with signing-only rights. |
| PublicKey<A> | Public material may be copied/encoded with explicit canonical parser/validation; public does not imply trusted identity. |
| Nonce<A> | Provider-admitted single-use sealing reservation; bound to key identity/generation and operation. Not a general byte-array alias. |
| Ciphertext<A> | Public authenticated-envelope candidate; parsing validates structure only, never grants authenticated plaintext. |
| CryptoProvider | Sealed authority issued by trusted runtime; cannot be minted through guest constructors, structural matching, casts, deserialization or FFI. |
| CryptoPolicy | Immutable operator policy descriptor; a guest can request a narrower policy, never grant authority, remove deny or bypass FIPS-required mode. |

Algorithm A is nominal and versioned, not an arbitrary integer or structural brand; algorithm and operation rights must match. Distinct type identities survive generics, type erasure, tuples, records, Option/Result, dynamic dispatch and separate compilation. Untrusted code cannot forge or bitcast an opaque handle, including in unsafe guest blocks; trusted native boundaries enforce provenance independently. Do not require a new language keyword; library-defined sealed nominal types and compiler-known properties are the proposed mechanism.

## Transitive secret classification

A value is secret-bearing if it owns, aliases, captures or recursively contains a secret-bearing value. Container, union, closure, generic argument, erased interface and dynamic object paths preserve this classification. Generic/structural inference cannot strip it. A secret-bearing aggregate is neither ordinary copyable nor ordinary serializable/printable; copying an ordinary proven-disjoint public field may be allowed without copying the secret. Moving an entire aggregate transfers all obligations exactly once. An opaque key identifier exposed for audit is a separate non-secret, non-authorizing value; it is not a reusable capability.

Enforce compiler rejection of secret-bearing arguments to ordinary formatting/interpolation/debug/trace/logging, reflection exports, serializers, generic copy, ordinary actor mail, snapshot and event-replay APIs. Host dynamic dispatch and FFI independently check the trusted metadata; unknown effects fail closed. A separately defined redacted representation may expose only explicitly public metadata (no secret-dependent lengths, values or timing claims). No raw secret reveal through an ordinary cast, borrow, indexing or toString. Intentional use of plaintext is through an explicit scoped secret-aware consumer or separately authorized audited release to a declared sink; that release is not an unrestricted ordinary conversion. Existing direct IO, host permission and tenant policies remain in force.

This is a bounded type/effect information-flow target; it is not full noninterference against secret-dependent control flow, timing, caches, OS administrators, or malicious trusted providers. Document residual channels. Sensitive conditional branches must not be advertised as constant time.

## Ownership, effects and provider lifecycle

States for each owned handle: LIVE, MOVED (old owner), CLOSED, REVOKED. A borrow is scoped to an admitted live owner; no overlapping mutable access, escape, use after move/close or unauthorized copy. Cancellation, throw/raise/failure, actor shutdown and hot reload must dispose the correct generation exactly once. No borrowed secret across suspension absent independent lifetime, pinning and cleanup proof; do not hold a critical actor-state guard across blocking/suspending provider work. Ordinary actor mail is prohibited; optional explicit capability transfer must authenticate receiver/tenant/provider/rights and atomically invalidate sender; cross-tenant transfer requires independent authorization and may be unsupported.

Provider-side secrets should remain non-exportable where feasible. Secure destruction requires an independently qualified non-elidable wipe or provider disposal contract, covering owned buffers and copies under the documented threat model. A logical clear, GC finalizer or ordinary memset is not evidence. Fail closed if required zeroization cannot be provided; distinguish disposal/revocation from physical erasure and hardware-backed retention. The existing alloc/secure policy is not yet secret-safe.

Use explicit susp/suspends and await for potentially waiting operations; no implicit suspension or carrier blocking. Errors are mandatory obligations using existing Result/failure semantics. Errors and diagnostics do not contain secret material. Cancelled or stale completions are disposed rather than published. Non-suspending deterministic RNG and explicitly bounded already-admitted provider operations have separate qualification.

## Authenticated encryption protocol

Conceptual signatures (notation, not new syntax):
- generate_key<A>(SecureRandom, CryptoProvider, CryptoPolicy) -> Result<EncryptionKey<A>, CryptoError>
- reserve_nonce<A>(borrow EncryptionKey<A>) -> Result<Nonce<A>, CryptoError>
- seal<A>(borrow EncryptionKey<A>, consume Nonce<A>, borrow SecretBytes, public AAD) -> Result<Ciphertext<A>, CryptoError>
- open<A>(borrow EncryptionKey<A>, Ciphertext<A>, public AAD) -> Result<SecretBytes, CryptoError>

Provider identity, tenant/actor generation, algorithm, permitted operation and current policy must be verified at admission and before publishing completion. Nonce reservation is atomic and consumed on attempted seal, including failure/cancellation; never reuse it. Preserve reservation history across concurrency and restore, or retire the key and use a fresh independent key before sealing again. Key usage limits and rotation are provider/profile specific. No caller-supplied production deterministic entropy or raw nonce bypass in the high-level API. Test-only providers are a separate unforgeable type/profile and cannot satisfy production secure capability.

For open, the provider owns pending plaintext until full tag/AAD verification succeeds and completion generation and rights are still current. Failure or cancellation publishes no plaintext and cleans temporary secret storage. A parse result or caller boolean is not authentication; the trusted provider alone supplies the receipt. Streaming support is separately designed to release only authenticated records; do not provide unauthenticated streaming plaintext.

FIPS-required success requires currently admitted validated module/configuration and approved service, not merely a matching algorithm or an application flag. No silent fallback or downgrade. Revocation invalidates pending publication; restoring snapshots cannot restore stale handles or provider authority.

## Actor state, snapshots and recovery

Secret-bearing fields are excluded from ordinary snapshots, event logs, diagnostics, replication payloads and debugger inspection even when nested or erased. Reject unsafe schemas statically where possible; enforce runtime boundary for erased/foreign values. Do not silently drop fields and then claim a complete snapshot: require explicit public projection and independent secret re-provisioning on restore. Persisting encrypted material is an explicit separate authenticated storage operation with versioned schema, scoped key custody and rollback policy. Keys and SecureRandom state never enter ordinary replay. Replaying simulation seeds is permitted when explicitly non-secret. Hot reload rebinds capabilities only after verified lifecycle/policy checks.

## Evidence gate

Every backend must prove paired positive and negative cases with actual typed guest compilation, including AOT where applicable. A parser failure is not a semantic rejection receipt. Record canonical diagnostic class and stage, source hash, compiler/runtime/provider identity, actual test receipt and target profile. Tests for optimized zeroization, native memory, provider failure, side channels and concurrent/restore behavior are separate from static typing. Model checking is scoped to explicit abstract state and never establishes primitive strength, FIPS certification or whole-program noninterference. Unknown, unsupported and unexecuted are not PASS.

Required proof obligations: nominal origin preservation; recursive secret classification; affine ownership and no stale-handle access; no unauthorized sink; nonce reservation linearizability; authentication and live authorization before publication; no provider downgrade; cancellation and shutdown cleanup; replay/restore invalidation. Formalize in finite-state models and prove compiler preservation across HIR/MIR, generic instantiation and optimization. Use independent implementation tests and negative controls.
