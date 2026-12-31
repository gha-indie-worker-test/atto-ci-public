# Agent context and untrusted result isolation v1

Status: DRAFT / PROPOSED. Extends CBC03/04/16 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631); complements #633–636 and #645–649. No existing contract is superseded.

## Contract

Treat retrieved text and tool responses as data, not authority. Actor-owned context has explicit tenant, lifetime and resource limits; cross-actor transfer requires an approved typed message and capability check. Context eviction cannot silently revoke durable obligations.

## Verification acceptance

Model noninterference for two tenants with explicit declassification; test foreign handles, stale generation, malicious instruction-shaped data and quota exhaustion.

## Rollout

Reconcile existing normative specifications and implementation diffs before ratification. Build independent reference models and defective controls in conformance; qualify exact-head guest execution separately for each backend. No grammar, implementation, proof or CI claim. Shared conversation coverage is provisional because the exact transcript was inaccessible.
