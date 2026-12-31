# Infrastructure ontology conformance (draft)
Normative proposal dependency: https://github.com/atto-lang/atto-spec/pull/1015
This is a proposed test contract, not executable coverage or a passing qualification.

| ID | Fixture / stimulus | Required oracle |
|---|---|---|
| ONT-01 | Valid typed actor graph, compile twice | Identical canonical artifact digest; no runtime interpreter |
| ONT-02 | Unknown type, invalid relation, duplicate identity | Compile rejection with stable diagnostic category |
| ONT-03 | Contradictory cardinality or capabilities | Reject statically decidable contradiction |
| ONT-04 | Runtime-dependent placement constraint | Explicit pending/unsatisfiable status, no false convergence |
| ONT-05 | One process hosting router, queue, durable object, workflow | Typed messaging and durable state round-trip |
| ONT-06 | Add nodes and redistribute infrastructure and application actors | Stable logical IDs, correct routing, unchanged ontology digest |
| ONT-07 | Require three independent failure domains on one node | Unsatisfiable, never silently downgrade |
| ONT-08 | Explicit local profile | Declared local guarantees enforced |
| ONT-09 | Reconcile same revision repeatedly | No duplicate creation or external effects within declared idempotency contract |
| ONT-10 | Crash before/after journal, apply and acknowledgement boundaries | Recover safely; no duplicate authoritative activation |
| ONT-11 | Concurrent stale plan and new revision | Reject stale generation/epoch |
| ONT-12 | Partition authority quorum and heal | Minority cannot acquire writer authority; conditional convergence after heal |
| ONT-13 | Migrate durable actor with source crash | Source fenced, destination bound, state preserved |
| ONT-14 | Process restart and independent machine loss | Recovery according to declared durability/replication policy |
| ONT-15 | Unauthorized relationship or cross-tenant access | Fail closed; no capability escalation |
| ONT-16 | Compatible upgrade and incompatible state change | Preserve identity; reject or require explicit migration |
| ONT-17 | Authorized rollback and unauthorized revision replay | New monotonic revision; replay rejected |
| ONT-18 | Remove actor with retention policy | Preserve or destroy state only as explicitly authorized |
| ONT-19 | Cancel reconciliation under backpressure | Bounded resources, no retained locks or leases |
| ONT-20 | Single-thread guest and multithread execution | Equivalent observable contract and no unbounded memory retention |
| ONT-21 | Unreachable node or unknown health | Never report verified convergence without evidence |
| ONT-22 | Reconciler bootstrap and restart | Trusted config restored; no dependency on proprietary control plane |

## Harness and evidence
Implement fixtures against the canonical grammar after spec approval; use deterministic seeds, controllable clock, network partition and crash injection, independent process/node isolation and durable state inspection. Capture backend/version, ontology digest, topology, event trace, authority epochs, resource high-water marks, expected/actual outcome and exit status. Verify safety across every observed transition, not only final state. Liveness checks require explicitly stated quorum, fairness and timing assumptions. Add bounded formal models for single writer, revision fencing, capability non-escalation and crash-safe reconciliation. Qualify applicable Tier-1 backends in both execution modes; report VERIFIED/PARTIAL/FAILED/NOT_EXECUTED/UNSUPPORTED/NOT_IMPLEMENTED without treating missing evidence as a pass. Preserve AOT, zero-GC capability and stackless continuation contracts. All cases currently NOT_EXECUTED; no fixtures or harness implemented by this document.
