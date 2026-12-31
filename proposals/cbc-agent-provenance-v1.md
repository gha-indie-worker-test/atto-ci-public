# Agent execution provenance and artifact admission v1

Status: DRAFT / PROPOSED. Extends CBC09/14/19 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631); complements #633–636 and #645–649. No existing contract is superseded.

## Contract

Bind accepted specification, semantic snapshot, compiler/checker identities, dependency graph, target, executable digest and receipt to a versioned manifest. Untrusted producers cannot assert their own expected theorem or authority. Admission rechecks trusted context; redaction and retention policies are explicit.

## Verification acceptance

Reject substituted executable, stale receipt, omitted dependency, wrong target, forged proof status and zero-step CI. Distinguish integrity from authenticity.

## Rollout

Reconcile existing normative specifications and implementation diffs before ratification. Build independent reference models and defective controls in conformance; qualify exact-head guest execution separately for each backend. No grammar, implementation, proof or CI claim. Shared conversation coverage is provisional because the exact transcript was inaccessible.
