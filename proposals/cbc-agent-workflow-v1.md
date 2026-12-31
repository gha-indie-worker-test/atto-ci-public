# Durable tool invocation recovery v1

Status: DRAFT / PROPOSED. Extends CBC17 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631). Complements research drafts #633–636; does not ratify grammar or change existing proposals.

## Proposed contract

Persist intent before dispatch; bind idempotency key to tenant, operation and payload digest. Distinguish pending, dispatched, confirmed, ambiguous and compensated. An ambiguous remote outcome requires reconciliation or a provider-supported idempotent retry; never infer success from timeout. Compensation is a separate effect with its own key.

## Verification and negative controls

Enumerate crashes before and after each durable transition and remote response; verify no conflicting payload reuse and no duplicate supported effect under explicit provider assumptions. Include non-idempotent provider negative control.

## Admission and rollout

Reconcile existing normative contracts and implementation PRs before ratification. First implement an independent bounded reference model in atto-platform-conformance, then add defective controls and exact-head executable receipts for Java, Rust and LLVM before extending other targets. Report assumptions, bounds and unsupported cases separately. No implementation, proof execution or CI is claimed by this document.
