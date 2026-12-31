# Deterministic replay and effect journal v1

Status: DRAFT / PROPOSED. Extends CBC03/16/17/19 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631). Complements research drafts #633–636; does not ratify grammar or change existing proposals.

## Proposed contract

Record ordered nondeterministic inputs, logical clock observations, scheduler choices where observable, and effect outcomes with semantic snapshot and schema identity. Replay consumes the journal without repeating external writes; mismatch fails closed. Redaction must not silently change replay semantics.

## Verification and negative controls

Check prefix equivalence for a deterministic transition function; mutate ordering, omit an event, change schema and inject duplicate effect. Cross-backend replay compares normalized observations, not host addresses.

## Admission and rollout

Reconcile existing normative contracts and implementation PRs before ratification. First implement an independent bounded reference model in atto-platform-conformance, then add defective controls and exact-head executable receipts for Java, Rust and LLVM before extending other targets. Report assumptions, bounds and unsupported cases separately. No implementation, proof execution or CI is claimed by this document.
