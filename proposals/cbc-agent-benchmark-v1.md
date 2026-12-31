# Agent benchmark experimental protocol v1

Status: DRAFT / PROPOSED. Extends CBC20 in [RFC #631](https://github.com/atto-lang/atto-spec/pull/631). Complements research drafts #633–636; does not ratify grammar or change existing proposals.

## Proposed contract

Freeze task intent, public contracts, hidden oracle, model version, tool permissions and budgets before trials. Randomize task order, use paired seeds where available, report all failures including unsupported and timeout. Separate proof acceptance from held-out behavioral success; prevent oracle leakage.

## Verification and negative controls

Publish per-task denominators, paired differences and uncertainty intervals; include deliberately weak contracts and incorrect implementations as false-acceptance controls. No comparative superiority claim before execution.

## Admission and rollout

Reconcile existing normative contracts and implementation PRs before ratification. First implement an independent bounded reference model in atto-platform-conformance, then add defective controls and exact-head executable receipts for Java, Rust and LLVM before extending other targets. Report assumptions, bounds and unsupported cases separately. No implementation, proof execution or CI is claimed by this document.
