# Agent tool authority and revocation v1

Status: DRAFT / PROPOSED. Extends CBC03/04/16 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631). Complements research drafts #633–636; does not ratify grammar or change existing proposals.

## Proposed contract

An invocation carries principal, audience, operation, resource scope, generation and expiry. Delegation intersects scope and never extends expiry. Authorization is checked at the effect boundary, not just planning. Revocation and effect admission have a defined linearization order; already committed effects are not undone. Untrusted tool output cannot grant authority.

## Verification and negative controls

Prove scope monotonicity and no admission after revocation in a finite transition model; reject confused deputy, stale generation, replay, forged scope and check/use race. Model external effects separately.

## Admission and rollout

Reconcile existing normative contracts and implementation PRs before ratification. First implement an independent bounded reference model in atto-platform-conformance, then add defective controls and exact-head executable receipts for Java, Rust and LLVM before extending other targets. Report assumptions, bounds and unsupported cases separately. No implementation, proof execution or CI is claimed by this document.
