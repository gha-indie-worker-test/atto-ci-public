# Hierarchical agent resource budgets v1

Status: DRAFT / PROPOSED. Extends CBC05/16 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631). Complements research drafts #633–636; does not ratify grammar or change existing proposals.

## Proposed contract

Reserve child quota atomically from parent; track spent, outstanding and available per resource dimension. Cancellation prevents new reservations and returns unused quota only after settlement. External irreversible consumption is not refunded. Deadline uses monotonic time; liveness requires explicit scheduler assumptions.

## Verification and negative controls

Prove conservation and nonnegative balances under reserve, consume, cancel and settle; test duplicate settlement, stale generation, overflow and cancellation race. Distinguish static bound from runtime quota.

## Admission and rollout

Reconcile existing normative contracts and implementation PRs before ratification. First implement an independent bounded reference model in atto-platform-conformance, then add defective controls and exact-head executable receipts for Java, Rust and LLVM before extending other targets. Report assumptions, bounds and unsupported cases separately. No implementation, proof execution or CI is claimed by this document.
