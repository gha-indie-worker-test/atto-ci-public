# RFC: typed capability declarations and explicit authority passing

**Status: DRAFT / source-design proposal.** This document does not grant host authority and does not claim compiler or runtime support.

## Summary

Introduce a source-level way to name the authority a function, module or actor requires, while preserving the distinction between:
1. inferred effects — what an operation may do;
2. capabilities — what authority the current execution actually possesses;
3. resource/cost guarantees — whether the execution is bounded.

This proposal elaborates the existing [unified inferred-effects and capability-admission model](unified-inferred-effects-v1.md) and [chapter 08](../spec/08-isolation-and-permissions.md). It must not redefine an effect row as a permission grant.

## Proposed declarations

Illustrative candidate syntax:

```atto
define capability FileRead for filesystem.read as
    resource Path
    scope path
    delegable false
    revocable true
end

define capability MetricsPublish for network.connect as
    resource Endpoint
    scope endpoint
    delegable true
    revocable true
end
```

A capability declaration names a typed authority class and its resource scope. It is a compile-time contract only. It cannot mint an authority token, widen a host permission, or cause a denied operation to succeed.

## Proposed callable and actor use

```atto
fnc load_config(path: Path, using storage: FileRead) -> Bytes
    with [io.file.read]
    // implementation
end

define actor MetricsWorker using [MetricsPublish] as
    // actor body
end
```

The exact grammar for capability parameters and actor requirements remains subject to parser/formatter review. If the language chooses a different spelling, the static and runtime rules below remain mandatory. A required capability is explicit in exported callable metadata and cannot be erased by generic specialization, function-value conversion, virtual dispatch or AOT linking.

## Authority model

Effective authority is the intersection of host policy, signed artifact ceiling, runtime/tenant policy, actor-local grants and explicitly delegated capabilities. Every operation is checked against the effective authority at the time the resource is used, not only when a handle is created.

- **Unforgeable provenance:** guest code cannot construct a valid capability from a string, integer, path, endpoint or serialized bytes.
- **Explicit possession:** a callable requiring authority must receive it through a checked capability parameter, lexical capability scope or a compiler intrinsic backed by a runtime-issued token.
- **Least authority:** a capability grants only named operations and a bounded resource scope; it does not imply sibling operations.
- **Attenuation:** delegation may remove operations, narrow resource scope, reduce quotas or shorten expiry; it must never widen authority.
- **Revocation:** revocation is generation/epoch fenced. Stale handles fail closed at the next operation boundary; cached authorization cannot outlive the policy epoch.
- **Non-transfer by serialization:** capabilities are not ordinary serializable values. Cross-actor or cross-tenant transfer requires a separate authenticated delegation protocol and destination admission.
- **No ambient escalation:** imports, effect annotations, actor type names, macros, reflection, hot loading and FFI declarations do not create authority.
- **Fail closed:** unknown resource semantics, unresolved dynamic dispatch, unknown native/FFI effects or unverifiable token provenance cannot be treated as authorized.

## Interaction with effects

The existing `with` effect row remains an upper bound over inferred may-effects. A callable may have an `io.file.read` effect but still lack a `FileRead` capability. Conversely, possessing `FileRead` does not mean every invocation performs I/O.

Static analysis checks that every reachable operation has a compatible capability requirement. Runtime admission checks the actual token, resource, tenant, revocation epoch and host policy. The effect system and capability system remain independent checks.

## Actor security

Actor state ownership is not a general capability. Access to another actor's sealed state remains forbidden; message passing and explicitly typed actor APIs remain the communication mechanism. A capability may authorize an external resource operation performed by an actor, but it cannot bypass mailbox admission, sealed-state loans, supervisor CONTROL authority, actor identity or isolation boundaries.

Untrusted actors receive only capabilities admitted by their trust profile. Child actors do not inherit all parent authority automatically; the spawn/delegation operation must name the attenuated grant set. Restart and migration must not resurrect revoked grants.

## Static and runtime diagnostics

Reject:
- constructing a capability without a trusted runtime issuer;
- invoking an operation without a statically compatible requirement;
- widening delegated rights or resource scope;
- using a stale/revoked epoch;
- using a capability for a different resource kind;
- capturing or serializing authority into an untrusted domain without an explicit delegation protocol;
- treating an effect row as a permission;
- silently dropping capability requirements during interface dispatch or linking.

Runtime failures should use stable permission-denied/revoked/expired error categories and must not leak protected resource details.

## Verification plan

- `CAP-ISSUER-001`: guest construction cannot forge an issuer-backed token.
- `CAP-LEAST-AUTH-001`: read does not authorize write; file authority does not authorize network.
- `CAP-ATTENUATE-001`: child grants are subsets of parent grants.
- `CAP-RESOURCE-SCOPE-001`: path/endpoint scope is enforced on canonical resource identity.
- `CAP-REVOKE-EPOCH-001`: revoke racing with operation admission has a defined linearization point.
- `CAP-NONTRANSFER-001`: serialization and ordinary mailbox transfer do not copy authority.
- `CAP-EFFECT-SEPARATION-001`: effect presence without capability is denied; capability without effect use is harmless.
- `CAP-AOT-DISPATCH-001`: requirements survive function values, generic specialization, virtual dispatch, hot loading and AOT linking.

Use model checking for concurrent grant/revoke/admission races and negative guest tests for every unauthorized operation. Host mocks alone do not establish isolation or guest enforcement.

## Compatibility and open questions

- Choose a canonical source grammar for capability parameters and actor requirements.
- Decide whether capabilities are linear, affine or explicitly duplicable by declared policy.
- Define delegation signatures, expiry, quotas and revocation consistency.
- Define how static linking represents issuer identity without embedding secrets.
- Specify FFI capability summaries and resource canonicalization rules.
- Reconcile with the existing flags-2-env permission schema without duplicating its manifest or changing its deny-by-default behavior.

## Lifecycle and asynchronous authority obligations (proposed refinement)

Reconcile with migration model PR #556 and logical actor activation PR #574. A grant is scoped to its issuer, tenant, resource identity, operation set, validity interval and applicable actor incarnation. Delegation must preserve all ancestor ceilings and revocation dependencies; migration and restart cannot renew or widen authority implicitly. A durable checkpoint stores logical requirements, not a reusable authority token. Restoration requires fresh admission under current policy.

For asynchronous operations distinguish admission, irreversible external effect and completion. Define the authorization linearization boundary per operation class; queued work must not rely solely on an earlier authorization snapshot. Revocation denies subsequent admission, but cannot promise reversal of already committed external effects. Unknown outcomes remain uncertain until reconciled; cancellation alone is not evidence of rollback. Quota delegation must conserve the parent budget across concurrent grants, with exactly-once settlement.

Target cases (NOT_EXECUTED): narrowed child grant, ancestor revocation, expired queued request, restart with changed policy, stale incarnation after migration, competing quota reservations, duplicate settlement and uncertain external completion. These are defensive contract obligations, not a new API or claim of runtime enforcement.
