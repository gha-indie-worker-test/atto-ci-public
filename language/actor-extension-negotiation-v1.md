# Actor extension negotiation and checkpoint interchange v1

Candidate synchronous profile. Applies to [deployment](../architecture/actor-deployment-api-v1.md), [persistence](actor-persistence-v1.md), [language-host ABI v1](actor-language-host-abi-v1.md), and [polyglot actor guest contract v1](../architecture/polyglot-actor-guest-contract-v1.md). The existing foreign language host ABI retains its own major version. No source syntax change.

Reference implementations across the foreign-actor and hotload stack (experimental, non-certifying): [atto-actor-abi.c](https://github.com/atto-lang/atto-actor-abi.c) (`<atto/actor_abi.h>` descriptors, negotiation, upgrade and fenced proposal checks), [atto-polyglot-actors](https://github.com/atto-lang/atto-polyglot-actors) (`ATTO_ACTOR_POLYGLOT_V1` in-process C11 host and FFI bindings), [atto-proxy-workers](https://github.com/atto-lang/atto-proxy-workers) (`ATTO_ACTOR_PROXY_V1` out-of-process framed IPC workers and fenced listener leases), and [atto-native-hotload.c](https://github.com/atto-lang/atto-native-hotload.c) (`ATTO_ACTOR_HOTLOAD_V1` native loader and generation leases).

## Admission

A loader must authenticate the image, dependencies, type and target before execution. A digest in an untrusted manifest grants no authority. The native v1 image remains seven native-endian unsigned 64-bit words in order (magic, ABI version, field count, logical schema, DATA protocol, flags, CONTROL protocol). A separate manifest binds layout, capabilities, artifact, snapshot and reply identities. Host pointers, padding, process-local handles and native byte order must never enter portable snapshots.

Extension bit positions 0 through 9 are core, message, state, polyglot, hotload, migration, durable, proxy, supervision and capability. Core must be required. Required and optional masks must be disjoint. Unknown required bits fail. Unknown optional bits drop out. Each requested known bit specifies a nonzero 16-bit major and minimum 16-bit minor. A provider matches exactly on major and at least on minor. Remove features with unsatisfied dependencies transitively. Missing required bits fail with empty selection. Selection cannot grant capabilities or waive manifest validation.

| Feature | Prerequisites in this profile |
| --- | --- |
| Hotload | Message, state and supervision |
| Migration | Hotload |
| Durable | Message and state |
| Proxy | Message |

Each stable logical identity resolves in an authenticated registry. A versioned actor type owns its field IDs across releases. Reordering preserves IDs. Renames require a verified mapping. Retired IDs cannot be reused. A change to a name-derived schema fingerprint still needs migration even when the logical field survives. Snapshot schema, in-memory layout and executable identity are distinct.

## Upgrade and durable turn

Synchronous same-layout replacement requires compatible protocols, identical type, target and selected requirements, and no additional capability. An altered schema, field count, layout or snapshot codec requires a separately authorized migration. Reject unsupported continuations. Quiesce the previous generation before publication. Migrate into unpublished storage, validate with the new decoder, atomically publish the generation and state, and retire only after all leases drain. Failure before publication retains the previous committed version.

A runtime-managed durable store must compare tenant, namespace, actor, owner epoch, revision, pinned generation and request binding under the write transaction. Reject stale proposals and revision exhaustion. Commit the snapshot, exact receipt, outbox and applicable alarm intents atomically before success. Replay must return the original receipt even across upgrades. Conflicting payload reuse fails. Schema rollback requires verified reverse migration or a compatible decoder. The previous executable alone is insufficient.

## Qualification

Exercise failed migration, queued mail, duplicate and conflicting retries, stale epoch and generation, crash during migration and on both sides of commit. Independent target decoders must restore the exact committed bytes and reject corruption. Report decoder interchange, executed transitions and live ownership transfer separately. No claim of general migration, distributed authority, AOT or backend certification follows from a restricted Counter fixture.
